from __future__ import annotations

import os
from pathlib import Path
import re
import shutil
import statistics
import subprocess
from typing import Any

try:
    from rapidocr_onnxruntime import RapidOCR
except ImportError:  # pragma: no cover
    RapidOCR = None  # type: ignore[assignment]

_RAPID_OCR_INSTANCE: Any = None


def _get_rapid_ocr():
    global _RAPID_OCR_INSTANCE
    if os.getenv("DISABLE_RAPID_OCR", "").lower() in ("1", "true", "yes"):
        return None
    if RapidOCR is None:
        return None
    if _RAPID_OCR_INSTANCE is None:
        _RAPID_OCR_INSTANCE = RapidOCR(
            use_cls=False,
            intra_op_num_threads=1,
            inter_op_num_threads=1,
        )
    return _RAPID_OCR_INSTANCE


def is_tesseract_available() -> bool:
    return shutil.which("tesseract") is not None


def _run_tesseract(image_path: Path) -> str | None:
    exe = shutil.which("tesseract")
    if not exe:
        return None
    try:
        proc = subprocess.run(
            [exe, str(image_path), "stdout", "--psm", "6"],
            capture_output=True,
            text=True,
            timeout=25,
            check=False,
        )
        if proc.returncode == 0:
            return proc.stdout
    except Exception:
        return None
    return None


def _format_indian_int(n: int) -> str:
    s = str(n)
    if len(s) <= 3:
        return s
    last3 = s[-3:]
    rest = s[:-3]
    parts = []
    while len(rest) > 2:
        parts.append(rest[-2:])
        rest = rest[:-2]
    if rest:
        parts.append(rest)
    return ",".join(reversed(parts)) + "," + last3


def _format_asuran_code_and_name(val_int: int, duration_months: int) -> tuple[str, str]:
    if val_int >= 100_000 and val_int % 50_000 == 0:
        lakhs = val_int / 100_000
        l_str = str(int(lakhs)) if lakhs.is_integer() else f"{lakhs:g}"
        code = f"ASURAN-{l_str}L-{duration_months}M"
    elif val_int >= 1_000 and val_int % 1_000 == 0:
        code = f"ASURAN-{val_int // 1000}K-{duration_months}M"
    else:
        code = f"ASURAN-{val_int}-{duration_months}M"
    name = f"Asuran {_format_indian_int(val_int)} Chit ({duration_months} Months)"
    return code, name


def _clean_number(token: str) -> str | None:
    cleaned = token.replace(",", "").replace(" ", "").strip()
    # OCR on lower-res images often reads thousands commas as dots (e.g. "2.500" -> "2500", "19.600" -> "19600")
    if re.fullmatch(r"\d+(?:\.\d{3})+", cleaned):
        cleaned = cleaned.replace(".", "")
    if re.fullmatch(r"\d+(?:\.\d{1,2})?", cleaned):
        return cleaned
    return None


def _parse_rapidocr_table(
    body_items: list[dict[str, Any]],
    table_w: float,
    img_h: float,
    *,
    x_offset: float = 0.0,
    header_total_value: str | None = None,
    header_duration: int | None = None,
) -> dict[str, Any]:
    y_tol = max(12.0, img_h * 0.018)
    sorted_items = sorted(body_items, key=lambda i: i["y_center"])

    rows_grouped: list[list[dict[str, Any]]] = []
    for it in sorted_items:
        if not rows_grouped or abs(it["y_center"] - rows_grouped[-1][0]["y_center"]) > y_tol:
            rows_grouped.append([it])
        else:
            rows_grouped[-1].append(it)

    candidate_rows: list[dict[str, Any]] = []
    for grp in rows_grouped:
        grp.sort(key=lambda i: i["x_left"])
        month_val: int | None = None
        inst_val: str | None = None
        disc_val: str | None = None
        prize_val: str | None = None

        for cell in grp:
            num_str = _clean_number(cell["text"])
            if not num_str:
                continue
            rel_x = (cell["x_center"] - x_offset) / table_w
            val = int(float(num_str))
            if rel_x < 0.18 and 1 <= val <= 240:
                month_val = val
            elif 0.18 <= rel_x < 0.46 and val >= 500:
                inst_val = num_str
            elif 0.46 <= rel_x < 0.67:
                disc_val = num_str
            elif rel_x >= 0.67 and val >= 1000:
                prize_val = num_str

        if inst_val is not None and (month_val is not None or disc_val is not None or prize_val is not None):
            candidate_rows.append(
                {
                    "month_number": month_val,
                    "installment_amount": inst_val,
                    "discount_amount": disc_val,
                    "prize_amount": prize_val,
                    "due_date": None,
                    "uncertain": False,
                }
            )

    if len(candidate_rows) >= 3:
        inst_nums = [float(r["installment_amount"]) for r in candidate_rows]
        med = statistics.median(inst_nums)
        while candidate_rows and (
            float(candidate_rows[0]["installment_amount"]) > med * 2.2
            or (
                float(candidate_rows[0]["installment_amount"]) < med * 0.45
                and candidate_rows[0].get("month_number") != 1
            )
        ):
            candidate_rows.pop(0)
        while candidate_rows and float(candidate_rows[-1]["installment_amount"]) > med * 2.2:
            candidate_rows.pop()

    for idx, row in enumerate(candidate_rows, start=1):
        row["month_number"] = idx

    total_value = header_total_value
    if candidate_rows and candidate_rows[-1].get("prize_amount"):
        last_prize = candidate_rows[-1]["prize_amount"]
        if total_value is None or float(last_prize) > float(total_value):
            total_value = last_prize

    duration_months = len(candidate_rows) if candidate_rows else header_duration

    suggested_code = None
    suggested_name = None
    if total_value and duration_months:
        val_int = int(float(total_value))
        suggested_code, suggested_name = _format_asuran_code_and_name(val_int, duration_months)

    warnings = [
        "Verify every extracted value against the source image before confirming."
    ]
    if duration_months and len(candidate_rows) != duration_months:
        warnings.append(
            f"Extracted {len(candidate_rows)} row(s) but detected duration {duration_months} months. Please review."
        )

    return {
        "ocr_available": True,
        "engine": "rapidocr",
        "fund_code": suggested_code,
        "name": suggested_name,
        "total_value": total_value,
        "member_limit": duration_months,
        "duration_months": duration_months,
        "start_date": None,
        "installments": candidate_rows,
        "warnings": warnings,
    }


def _extract_schedule_rapidocr(image_path: Path) -> dict[str, Any] | None:
    ocr = _get_rapid_ocr()
    if ocr is None:
        return None
    try:
        from PIL import Image
        import io

        with Image.open(image_path) as im:
            img_w, img_h = im.size
            max_dim = max(img_w, img_h)
            if max_dim > 800:
                scale = 800.0 / max_dim
                new_size = (max(1, int(img_w * scale)), max(1, int(img_h * scale)))
                resized = im.convert("RGB").resize(new_size, Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                resized.save(buf, format="JPEG", quality=85)
                img_w, img_h = new_size
                result, _ = ocr(buf.getvalue(), use_cls=False)
            else:
                result, _ = ocr(str(image_path), use_cls=False)
    except Exception:
        return None

    if not result:
        return None

    items: list[dict[str, Any]] = []
    for box, text, conf in result:
        xs = [p[0] for p in box]
        ys = [p[1] for p in box]
        x_left = min(xs)
        x_center = sum(xs) / 4.0
        y_center = sum(ys) / 4.0
        items.append(
            {
                "x_left": x_left,
                "x_center": x_center,
                "y_center": y_center,
                "text": str(text).strip(),
                "conf": float(conf),
            }
        )

    header_items = [it for it in items if it["y_center"] < img_h * 0.22]
    total_value: str | None = None
    duration_months: int | None = None

    for it in header_items:
        txt = it["text"]
        digits_only = re.sub(r"\D", "", txt)
        if len(digits_only) >= 9 and not ("," in txt and len(digits_only) <= 8):
            continue
        for m in re.findall(r"\d{1,3}(?:,\d{2,3})+", txt):
            num_str = _clean_number(m)
            if not num_str:
                continue
            val = int(float(num_str))
            if 10000 <= val <= 100_000_000:
                if total_value is None or val > int(float(total_value)):
                    total_value = num_str
        if it["x_center"] > img_w * 0.55:
            for m in re.findall(r"\b(\d{1,2})\b", txt):
                val = int(m)
                if 6 <= val <= 60:
                    duration_months = val

    body_items = [it for it in items if it["y_center"] >= img_h * 0.18]

    left_months = [
        it for it in body_items
        if (it["x_center"] / img_w) < 0.18
        and (_clean_number(it["text"]) or "").isdigit()
        and 1 <= int(float(_clean_number(it["text"]) or "0")) <= 24
    ]
    right_months = [
        it for it in body_items
        if 0.50 <= (it["x_center"] / img_w) <= 0.65
        and (_clean_number(it["text"]) or "").isdigit()
        and 1 <= int(float(_clean_number(it["text"]) or "0")) <= 24
    ]

    if len(left_months) >= 3 and len(right_months) >= 3:
        mid_x = img_w * 0.50
        left_items = [it for it in body_items if it["x_center"] < mid_x]
        right_items = [it for it in body_items if it["x_center"] >= mid_x]
        left_fund = _parse_rapidocr_table(
            left_items, mid_x, img_h, x_offset=0.0, header_duration=duration_months
        )
        right_fund = _parse_rapidocr_table(
            right_items, img_w - mid_x, img_h, x_offset=mid_x, header_duration=duration_months
        )
        if len(left_fund["installments"]) >= 3 and len(right_fund["installments"]) >= 3:
            return {
                **left_fund,
                "funds": [left_fund, right_fund],
                "warnings": [
                    f"Detected 2 side-by-side funds ({left_fund.get('fund_code') or 'Fund 1'} and {right_fund.get('fund_code') or 'Fund 2'}). Review and save each fund."
                ],
            }

    return _parse_rapidocr_table(
        body_items,
        img_w,
        img_h,
        x_offset=0.0,
        header_total_value=total_value,
        header_duration=duration_months,
    )


def parse_schedule_text(raw_text: str) -> dict[str, Any]:
    """
    Best-effort parser for printed chit fund schedules (including Tamil/English sheets).
    Uncertain or missing values are left null and flagged for admin review.
    """
    rows: list[dict[str, Any]] = []
    token = r"(?:[\d,]+(?:\.\d{1,2})?|-+|பதிவிற்காக)"
    line_pattern = re.compile(rf"^\s*(\d{{1,3}})\s+([\d,]+(?:\.\d{{1,2}})?)(?:\s+({token}))?(?:\s+({token}))?")
    for line in raw_text.splitlines():
        m = line_pattern.match(line)
        if m:
            month = int(m.group(1))
            if 1 <= month <= 240:
                inst = m.group(2).replace(",", "")
                raw_disc = m.group(3)
                raw_prize = m.group(4)
                disc = None if (not raw_disc or raw_disc.startswith("-")) else raw_disc.replace(",", "")
                prize = (
                    None
                    if (not raw_prize or raw_prize.startswith("-") or "பதிவிற்காக" in raw_prize)
                    else raw_prize.replace(",", "")
                )
                rows.append(
                    {
                        "month_number": month,
                        "installment_amount": inst,
                        "discount_amount": disc,
                        "prize_amount": prize,
                        "due_date": None,
                        "uncertain": False,
                    }
                )
    return {
        "ocr_available": True,
        "engine": "tesseract",
        "raw_text_preview": raw_text[:1500],
        "fund_code": None,
        "name": None,
        "total_value": None,
        "member_limit": None,
        "duration_months": len(rows) if rows else None,
        "start_date": None,
        "installments": rows,
        "warnings": (
            ["Verify every extracted digit and fund header against the source image before confirming."]
            if rows
            else ["OCR did not detect structured schedule rows. Enter or correct rows manually."]
        ),
    }


def parse_ledger_text(raw_text: str) -> dict[str, Any]:
    """
    Best-effort parser for handwritten payment ledger photos.
    Never infers a payment from a blank date or blank amount.
    """
    rows: list[dict[str, Any]] = []
    date_pattern = re.compile(r"(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})")
    amount_pattern = re.compile(r"(\d{2,7}(?:\.\d{1,2})?)")

    for idx, line in enumerate(raw_text.splitlines(), start=1):
        stripped = line.strip()
        if not stripped:
            continue
        date_m = date_pattern.search(stripped)
        amt_matches = amount_pattern.findall(stripped)
        if date_m and amt_matches:
            rows.append(
                {
                    "row_index": idx,
                    "month_number": None,
                    "raw_date": date_m.group(1),
                    "payment_date": None,
                    "amount": amt_matches[-1],
                    "payment_method": "CASH",
                    "uncertain": True,
                    "selected": False,
                    "note": "Verify date, month number, and amount against handwriting.",
                }
            )
    return {
        "ocr_available": True,
        "engine": "tesseract",
        "raw_text_preview": raw_text[:1500],
        "rows": rows,
        "warnings": [
            "Handwriting OCR is assistive only. Blank or unconfirmed rows will not be saved.",
            "Confirm month number, payment date (YYYY-MM-DD), and amount for each checked row.",
        ],
    }


def extract_fund_schedule(image_path: Path) -> dict[str, Any]:
    rapid = _extract_schedule_rapidocr(image_path)
    if rapid is not None and len(rapid.get("installments", [])) > 0:
        return rapid

    raw_text = _run_tesseract(image_path)
    if raw_text is not None:
        return parse_schedule_text(raw_text)

    return {
        "ocr_available": False,
        "engine": "manual_fallback",
        "fund_code": None,
        "name": None,
        "total_value": None,
        "member_limit": None,
        "duration_months": None,
        "start_date": None,
        "installments": [
            {
                "month_number": 1,
                "installment_amount": "",
                "discount_amount": "",
                "prize_amount": "",
                "due_date": None,
                "uncertain": True,
            }
        ],
        "warnings": [
            "OCR could not detect schedule rows automatically. Use the side-by-side image viewer to enter the schedule manually."
        ],
    }


def extract_payment_ledger(image_path: Path) -> dict[str, Any]:
    raw_text = _run_tesseract(image_path)
    if raw_text is None:
        return {
            "ocr_available": False,
            "engine": "manual_fallback",
            "rows": [
                {
                    "row_index": 1,
                    "month_number": None,
                    "payment_date": "",
                    "amount": "",
                    "payment_method": "CASH",
                    "uncertain": True,
                    "selected": False,
                    "note": "Manual entry required (handwriting OCR requires manual verification).",
                }
            ],
            "warnings": [
                "Enter confirmed payment rows from the ledger image manually and check each row to save."
            ],
        }
    return parse_ledger_text(raw_text)
