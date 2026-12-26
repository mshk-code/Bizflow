import io
import os
import re
from datetime import datetime
from typing import Any

import fitz  # PyMuPDF
import httpx
import numpy as np
import pytesseract
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, ImageFilter, ImageOps

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://oaoocxubdgsxgjlgsmbx.supabase.co").rstrip("/")
SUPABASE_KEY = os.environ.get(
    "SUPABASE_PUBLISHABLE_KEY",
    os.environ.get("SUPABASE_ANON_KEY", "sb_publishable_Ilrt-YdJxfuOdjXeK9WSmQ_TVCe3zUZ"),
)
MAX_FILE_BYTES = 4_500_000  # Vercel Function body cap

CATEGORIES = (
    "Purchase Invoice",
    "Sales Invoice",
    "Utility Bill",
    "Office Expense",
    "Other Business Documents",
)

app = FastAPI(title="BizFlow Python OCR Service", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://bizzfloww.vercel.app",
        "http://localhost:5500",
        "http://127.0.0.1:5500",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_origin_regex=r"https://[a-zA-Z0-9-]+\.vercel\.app",
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


async def verify_supabase_user(authorization: str | None) -> dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    token = authorization[7:].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Missing bearer token")

    async with httpx.AsyncClient(timeout=8.0) as client:
        resp = await client.get(
            f"{SUPABASE_URL}/auth/v1/user",
            headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {token}"},
        )
    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return resp.json()


def is_allowed_file(filename: str, content_type: str | None, data: bytes) -> str:
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "").lower()
    if data.startswith(b"%PDF") or ext == "pdf" or content_type == "application/pdf":
        return "pdf"
    if data.startswith(b"\xff\xd8\xff") or ext in {"jpg", "jpeg"}:
        return "image"
    if data.startswith(b"\x89PNG\r\n\x1a\n") or ext == "png":
        return "image"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image"
    raise HTTPException(status_code=400, detail="Unsupported format. Upload JPG, JPEG, PNG, WEBP, or PDF.")


def upscale_if_needed(img: Image.Image, min_dim: int = 1200, max_dim: int = 2200) -> Image.Image:
    w, h = img.size
    longest = max(w, h) or 1
    scale = 1.0
    if longest > max_dim:
        scale = max_dim / longest
    elif longest < min_dim:
        scale = min(3.0, min_dim / longest)
    if abs(scale - 1.0) > 0.05:
        img = img.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)
    return img


def assess_blur(gray_arr: np.ndarray) -> float:
    """Laplacian variance heuristic for blur detection."""
    a = gray_arr.astype(np.float32)
    if a.shape[0] < 10 or a.shape[1] < 10:
        return 0.0
    lap = (
        -4.0 * a[1:-1, 1:-1]
        + a[:-2, 1:-1]
        + a[2:, 1:-1]
        + a[1:-1, :-2]
        + a[1:-1, 2:]
    )
    return float(np.var(lap))


def adaptive_normalize(gray_img: Image.Image) -> tuple[Image.Image, float]:
    """Remove shadows, thermal-paper tint, and glare via 2D integral-image local mean."""
    arr = np.asarray(gray_img, dtype=np.float32)
    blur_score = assess_blur(arr)
    h, w = arr.shape
    r = max(18, min(w, h) // 22)

    pad = np.pad(arr, ((1, 0), (1, 0)), mode="constant", constant_values=0.0)
    sat = np.cumsum(np.cumsum(pad, axis=0), axis=1)

    ys = np.arange(h)
    xs = np.arange(w)
    y1 = np.maximum(0, ys - r)[:, None]
    y2 = np.minimum(h - 1, ys + r)[:, None]
    x1 = np.maximum(0, xs - r)[None, :]
    x2 = np.minimum(w - 1, xs + r)[None, :]

    area = (y2 - y1 + 1) * (x2 - x1 + 1)
    sums = sat[y2 + 1, x2 + 1] - sat[y1, x2 + 1] - sat[y2 + 1, x1] + sat[y1, x1]
    local_mean = sums / area

    diff = local_mean - arr
    out = np.where(diff > 7.0, np.clip(255.0 - diff * 7.5, 0.0, 255.0), 255.0).astype(np.uint8)
    return Image.fromarray(out, mode="L"), blur_score


def ocr_image_with_confidence(img: Image.Image) -> tuple[str, float]:
    config = "--oem 3 --psm 6 -c preserve_interword_spaces=1"
    data = pytesseract.image_to_data(img, lang="eng", config=config, output_type=pytesseract.Output.DICT)
    lines: dict[tuple[int, int, int], list[str]] = {}
    confs: list[float] = []
    n = len(data["text"])
    for i in range(n):
        txt = (data["text"][i] or "").strip()
        if not txt:
            continue
        key = (int(data["block_num"][i]), int(data["par_num"][i]), int(data["line_num"][i]))
        lines.setdefault(key, []).append(txt)
        try:
            c = float(data["conf"][i])
            if c >= 0:
                confs.append(c)
        except (TypeError, ValueError):
            pass

    joined = "\n".join(" ".join(words) for words in lines.values())
    avg_conf = round(sum(confs) / len(confs), 1) if confs else 0.0
    return joined, avg_conf


def extract_best_ocr_from_pil(pil_img: Image.Image) -> tuple[str, float, float]:
    img = ImageOps.exif_transpose(pil_img).convert("L")
    img = upscale_if_needed(img)

    norm_img, blur_score = adaptive_normalize(img)
    text1, conf1 = ocr_image_with_confidence(norm_img)

    # Fallback sharpened autocontrast pass if adaptive pass got weak signal
    if len(text1.strip()) < 25 or conf1 < 48:
        sharp_img = ImageOps.autocontrast(img, cutoff=1).filter(ImageFilter.SHARPEN)
        text2, conf2 = ocr_image_with_confidence(sharp_img)
        if (conf2 > conf1 and len(text2.strip()) >= len(text1.strip()) * 0.7) or len(text2.strip()) > len(text1.strip()) + 20:
            return text2, conf2, blur_score
    return text1, conf1, blur_score


def normalize_date_str(raw: str) -> str | None:
    s = raw.strip()
    for fmt in ("%d-%b-%Y", "%d/%b/%Y", "%d %b %Y", "%d-%B-%Y", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y-%m-%d", "%d/%m/%y", "%d-%m-%y"):
        try:
            dt = datetime.strptime(s, fmt)
            if 1990 <= dt.year <= 2100:
                return dt.strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def clean_num(s: str) -> float | None:
    try:
        v = float(s.replace(",", "").strip())
        return round(v, 2) if 0 <= v < 10_000_000 else None
    except ValueError:
        return None


def detect_category(text: str) -> str:
    low = text.lower()
    if any(k in low for k in ("electricity", "power bill", "water bill", "broadband", "wifi", "internet", "airtel", "jio", "vi ", "bsnl", "bescom", "msedcl", "tata power", "adani electricity", "gas bill", "meter no", "consumer no", "utility")):
        return "Utility Bill"
    if any(k in low for k in ("stationery", "printer", "toner", "cartridge", "courier", "office rent", "office", "software", "subscription", "domain", "hosting", "furniture", "maintenance", "repair", "cleaning", "internet pack")):
        return "Office Expense"
    if any(k in low for k in ("sold to", "customer copy", "sales invoice", "sale bill", "buyer")):
        return "Sales Invoice"
    if any(k in low for k in ("invoice", "cash bill", "tax invoice", "bill no", "inv no", "gstin", "cgst", "sgst", "igst", "sub total", "subtotal", "grand total", "total", "received", "receipt", "vendor", "supplier", "hotel", "restaurant", "mart", "traders", "store")):
        return "Purchase Invoice"
    return "Other Business Documents"


def parse_line_items(text: str) -> list[dict[str, Any]]:
    table_header_word = re.compile(r"\b(items?|particulars?|desc(?:ription)?|product|goods|menu|qty|q\s*ty|rate|price|mrp|amt|amount)\b", re.I)
    footer_stop = re.compile(r"\b(sub\s*tota?l?|grand\s*tota?l?|net\s*(?:amt|amount|tota?l?)|bill\s*tota?l?|final\s*tota?l?|tota?l?\s*(?:amt|amount|qty|items?|payable)|tot\.?\s*/?\s*items?|cgst\w*|sgst\w*|igst\w*|utgst\w*|gstin?|vat|cess|round\s*off|discount|received|cash\s*received|amount\s*paid|tendered|balance\s*due|change\s*due|thank\s*you|visit\s*again)\b|^(?:[a-z]\s+)?(?:sub\s*tota?l?|tota?l?)\b", re.I)
    meta_skip = re.compile(r"\b(ph|tel|mob|mobile|phone|fax|inv|invoice|cash\s*bill|tax\s*invoice|bill\s*no|receipt|table\s*\d*|kot|token|gstin|fssai|pan|cin|pin|road|rd|street|st|lane|nagar|colony|sector|phase|block|floor|plot|near|opp|highway|district|dist|taluka|india|hotel|restaurant|cashier|counter|upi\s*ref)\b|^(?:[a-z]{1,2}\s+)?no\.?\s*[:\-]?\s*\d+|^\d+/\d+\s+[A-Za-z]|-\s*\d{5,6}\b", re.I)
    date_pat = re.compile(r"\b\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}\b|\b\d{1,2}\s*[/\-. ]\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s*[/\-. ]\s*\d{2,4}\b|\b\d{4}[/\-.]\d{1,2}[/\-.]\d{1,2}\b", re.I)
    time_pat = re.compile(r"\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\b|\b(?:am|pm)\b$", re.I)
    pct_ratio = re.compile(r"\d+(?:\.\d+)?\s*%|\b\d+\s*/\s*\d+\b|\b\d{3,4}[-\s]\d{6,}\b|\b\d{6,}\b")

    cleaned = re.sub(r"(\d),(\d{3})(?!\d)", r"\1\2", text)
    cleaned = re.sub(r"(\d),(\d{2})(?!\d)", r"\1.\2", cleaned)
    cleaned = cleaned.replace("/-", " ").replace("₹", " ")
    cleaned = re.sub(r"\b(?:rs\.?|inr)\s*(?=\d)", " ", cleaned, flags=re.I)

    lines = [l.strip() for l in re.split(r"\r?\n+", cleaned) if l.strip()]
    start_idx = 0
    found_header = False
    for i in range(min(len(lines), int(len(lines) * 0.75) + 1)):
        l = lines[i]
        if date_pat.search(l) or re.search(r"\b\d{6,}\b", l):
            continue
        matches = {w.replace(" ", "") for w in table_header_word.findall(l.lower())}
        has_item = any(k in matches for k in ("item", "items", "particular", "particulars", "desc", "description", "product", "goods", "menu"))
        has_val = any(k in matches for k in ("qty", "rate", "price", "mrp", "amt", "amount"))
        if (has_item and has_val) or len(matches) >= 3:
            start_idx = i + 1
            found_header = True

    if not found_header and len(lines) >= 4:
        last_meta = -1
        for i in range(int(len(lines) * 0.6)):
            l = lines[i]
            if date_pat.search(l) or time_pat.search(l) or meta_skip.search(l):
                last_meta = i
        if 0 <= last_meta < len(lines) - 1:
            start_idx = last_meta + 1

    rows: list[dict[str, Any]] = []
    pending_name = ""
    last_cont = False

    def qty_price(work: str, nums: list[float]) -> tuple[float, float]:
        qty, price = 1.0, nums[-1]
        if len(nums) >= 3:
            total = nums[-1]
            found = False
            for a in range(len(nums) - 1):
                for b in range(a + 1, len(nums) - 1):
                    if abs(nums[a] * nums[b] - total) < 0.6:
                        qty, price = min(nums[a], nums[b]), max(nums[a], nums[b])
                        found = True
                        break
                if found:
                    break
            if not found:
                qty, price = nums[0], nums[1]
        elif len(nums) == 2:
            a, b = nums
            if re.search(r"\d\s*[xX×*@]\s*\d", work) or (a.is_integer() and a <= 100 and a < b):
                qty, price = a, b
            elif a > 0 and (b / a).is_integer() and b / a <= 100:
                qty, price = b / a, a
            else:
                qty, price = 1.0, b
        return qty, price

    for raw in lines[start_idx:]:
        if footer_stop.search(raw):
            if rows and re.search(r"\b(sub\s*tota?l?|grand\s*tota?l?|tota?l?|thank\s*you|received)\b", raw, re.I):
                break
            pending_name = ""
            continue
        if date_pat.search(raw) or time_pat.search(raw) or meta_skip.search(raw) or pct_ratio.search(raw):
            pending_name = ""
            continue

        if not re.search(r"[A-Za-z\u0900-\u097F]", raw):
            p_nums = [float(x) for x in re.findall(r"\d+(?:\.\d+)?", raw) if 0 < float(x) < 50000]
            if pending_name and 1 <= len(p_nums) <= 3 and (any(n > 1 for n in p_nums) or re.search(r"\d\.\d{2}", raw)):
                q, p = qty_price(raw, p_nums)
                rows.append({"name": pending_name, "qty": q, "price": p})
                pending_name = ""
                last_cont = False
            continue

        if not re.search(r"\d", raw):
            cont = re.sub(r"[^A-Za-z\u0900-\u097F\s&()'/-]", " ", raw)
            cont = re.sub(r"\s+", " ", cont).strip()
            if 2 <= len(cont) <= 32 and re.match(r"^[A-Za-z\u0900-\u097F]", cont) and not re.search(r"\b(cash|bill|hotel|veg|road|table|thank|visit)\b", cont, re.I):
                if rows and not pending_name and not last_cont and len(cont.split()) <= 3:
                    rows[-1]["name"] = re.sub(r"\s+", " ", rows[-1]["name"] + " " + cont).strip()
                    last_cont = True
                else:
                    pending_name = (pending_name + " " + cont).strip()
            continue

        line = re.sub(r"^\d{1,2}\s*[.)\-:]\s+", "", raw)
        norm = re.sub(r"(\d)\s*[xX×*@]\s*(\d)", r"\1 \2", line)
        sno = re.match(r"^(\d{1,2})\s+([A-Za-z\u0900-\u097F].*)$", norm)
        work = norm
        if sno:
            after = re.findall(r"\d+(?:\.\d+)?", re.sub(r"\b\d+(?:\.\d+)?\s*(?:kg|gm|g|mg|ml|ltr|l|oz|pcs|pc|pack|pkt)\b", " ", sno.group(2), flags=re.I))
            if len(after) >= 2:
                work = sno.group(2)

        line_nums = re.sub(r"\b\d+(?:\.\d+)?\s*(?:kg|gm|g|mg|ml|ltr|l|oz|pcs|pc|pack|pkt)\b", " ", work, flags=re.I)
        nums = [float(x) for x in re.findall(r"\d+(?:\.\d+)?", line_nums) if 0 < float(x) < 50000]

        name = re.sub(r"[$=@:|*×'‘’“”]", " ", work)
        name = re.sub(r"\b(?:rs|inr|mrp|qty|nos|pcs|pc|each|rate|amt)\b\.?", " ", name, flags=re.I)
        name = re.sub(r"(?:^|\s)\d+(?:\.\d+)?(?=\s|$)", " ", name)
        name = re.sub(r"\s[xX]\s", " ", name)
        name = re.sub(r"[-–]+$", " ", name)
        name = re.sub(r"\s+", " ", name).strip()

        if len(name) < 2 or not re.search(r"[A-Za-z\u0900-\u097F]{2,}", name):
            pending_name = ""
            continue

        if nums and all(n <= 1 for n in nums) and not re.search(r"\d\.\d{2}", work):
            pending_name = name
            continue
        if not nums:
            pending_name = name
            continue

        pending_name = ""
        last_cont = False
        q, p = qty_price(work, nums)
        rows.append({"name": name, "qty": q, "price": p})
    return rows


def extract_document_fields(text: str, filename: str) -> dict[str, Any]:
    lines = [l.strip() for l in re.split(r"\r?\n+", text or "") if l.strip()]

    # 1. Vendor / Shop Name (top lines before address/phone/invoice labels)
    vendor_name = ""
    skip_vendor = re.compile(
        r"^(?:tax\s*invoice|cash\s*bill|retail\s*invoice|bill\s*of\s*supply|invoice|receipt|estimate|quotation|duplicate|original|copy)\b|"
        r"\b(?:inv(?:oice)?\s*no|bill\s*no|gstin|date|time|ph|tel|mob|road|street|pin|www\.|http|@)\b|\d{5,}",
        re.I,
    )
    for line in lines[:7]:
        clean = re.sub(r"[^A-Za-z0-9\s&.,'()-]", " ", line)
        clean = re.sub(r"\s+", " ", clean).strip(" .,-:")
        if len(clean) >= 3 and re.search(r"[A-Za-z]{3,}", clean) and not skip_vendor.search(clean):
            vendor_name = clean[:80]
            break
    if not vendor_name and filename:
        vendor_name = re.sub(r"[_\-]+", " ", filename.rsplit(".", 1)[0]).strip()[:80]

    # 2. Invoice Number
    invoice_number = ""
    inv_match = re.search(
        r"(?:tax\s*)?(?:invoice|inv|bill|receipt|voucher|ref)\s*(?:no\.?|number|#)?\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9\-/]{1,30})",
        text,
        re.I,
    )
    if not inv_match:
        inv_match = re.search(r"\bnv\s*no\.?\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9\-/]{1,30})", text, re.I)
    if inv_match:
        cand = inv_match.group(1).strip(" :-")
        if cand.lower() not in {"no", "number", "date"}:
            invoice_number = cand

    # 3. Invoice Date
    invoice_date = None
    date_matches = re.findall(
        r"\b(\d{1,2}[-/ ](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[-/ ]\d{2,4}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{4}-\d{2}-\d{2})\b",
        text,
        re.I,
    )
    for dm in date_matches:
        iso = normalize_date_str(dm)
        if iso:
            invoice_date = iso
            break

    # 4. Tax Amount (CGST + SGST / IGST / GST / Tax)
    tax_amount: float | None = None
    cgst = re.findall(r"\bcgst\b[^\n\d]{0,18}(\d+(?:,\d{3})*(?:\.\d{1,2})?)", text, re.I)
    sgst = re.findall(r"\bsgst\b[^\n\d]{0,18}(\d+(?:,\d{3})*(?:\.\d{1,2})?)", text, re.I)
    igst = re.findall(r"\bigst\b[^\n\d]{0,18}(\d+(?:,\d{3})*(?:\.\d{1,2})?)", text, re.I)
    if cgst or sgst or igst:
        total_tax = 0.0
        for arr in (cgst[-1:], sgst[-1:], igst[-1:]):
            if arr:
                v = clean_num(arr[0])
                if v is not None:
                    total_tax += v
        tax_amount = round(total_tax, 2)
    else:
        gen_tax = re.findall(r"\b(?:total\s*tax|gst|vat|tax\s*(?:amt|amount)?)\b[^\n\d]{0,18}(\d+(?:,\d{3})*(?:\.\d{1,2})?)", text, re.I)
        if gen_tax:
            tax_amount = clean_num(gen_tax[-1])

    # 5. Total Amount (prioritize Grand/Net/Payable Total over Sub Total)
    total_amount = 0.0
    total_patterns = [
        r"(?:grand\s*total|net\s*(?:total|amount|payable)|amount\s*payable|bill\s*amount|invoice\s*total|final\s*total)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)",
        r"(?:^|\n)\s*(?:[a-z]\s+)?total\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)",
        r"(?:received|amount\s*paid|paid)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)",
        r"sub\s*total\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)",
    ]
    for pat in total_patterns:
        matches = re.findall(pat, text, re.I)
        if matches:
            v = clean_num(matches[-1])
            if v and v > 0:
                total_amount = v
                break

    items = parse_line_items(text)
    if total_amount == 0.0 and items:
        total_amount = round(sum(it["qty"] * it["price"] for it in items), 2)

    category = detect_category(text)

    return {
        "vendor_name": vendor_name,
        "invoice_number": invoice_number,
        "invoice_date": invoice_date,
        "total_amount": total_amount,
        "tax_amount": tax_amount,
        "category": category,
        "items": items,
    }


@app.get("/")
@app.get("/api/health")
def health():
    return {
        "ok": True,
        "service": "BizFlow Python Tesseract OCR",
        "tesseract_version": str(pytesseract.get_tesseract_version()),
    }


@app.post("/api/ocr/extract")
async def extract_ocr(
    file: UploadFile = File(...),
    mode: str = Form("document"),
    authorization: str | None = Header(default=None),
):
    await verify_supabase_user(authorization)

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty file uploaded")
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 4.5 MB OCR limit. Please compress or crop the image.")

    filename = file.filename or "document"
    kind = is_allowed_file(filename, file.content_type, data)

    texts: list[str] = []
    confs: list[float] = []
    blurs: list[float] = []

    try:
        if kind == "pdf":
            pdf = fitz.open(stream=data, filetype="pdf")
            for page_idx in range(min(len(pdf), 5)):
                page = pdf[page_idx]
                digital = page.get_text("text").strip()
                if len(digital) >= 30:
                    texts.append(digital)
                    confs.append(95.0)
                    blurs.append(200.0)
                else:
                    pix = page.get_pixmap(matrix=fitz.Matrix(220 / 72, 220 / 72), alpha=False)
                    pil = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                    txt, conf, blur = extract_best_ocr_from_pil(pil)
                    if txt.strip():
                        texts.append(txt)
                    confs.append(conf)
                    blurs.append(blur)
            pdf.close()
        else:
            pil = Image.open(io.BytesIO(data))
            txt, conf, blur = extract_best_ocr_from_pil(pil)
            if txt.strip():
                texts.append(txt)
            confs.append(conf)
            blurs.append(blur)
    except HTTPException:
        raise
    except Exception as exc:
        return {
            "ok": True,
            "extracted_text": "",
            "confidence": 0.0,
            "is_blurry": True,
            "warning": f"Could not read document clearly ({exc}). You can still fill details manually below.",
            "fields": {
                "vendor_name": "",
                "invoice_number": "",
                "invoice_date": None,
                "total_amount": 0.0,
                "tax_amount": None,
                "category": "Other Business Documents",
                "items": [],
            },
        }

    full_text = "\n\n".join(texts).strip()
    avg_conf = round(sum(confs) / len(confs), 1) if confs else 0.0
    min_blur = min(blurs) if blurs else 0.0
    is_blurry = len(full_text) < 12 or avg_conf < 48.0 or (min_blur < 35.0 and avg_conf < 65.0)

    warning = ""
    if not full_text:
        warning = "No readable text found — image may be blurry, too dark, or blank. Please review/enter details manually."
    elif is_blurry:
        warning = "Low OCR clarity detected (blurry or low contrast). Please double-check extracted values before saving or approving."

    fields = extract_document_fields(full_text, filename)

    return {
        "ok": True,
        "extracted_text": full_text,
        "confidence": avg_conf,
        "blur_score": round(min_blur, 1),
        "is_blurry": is_blurry,
        "warning": warning,
        "fields": fields,
    }
