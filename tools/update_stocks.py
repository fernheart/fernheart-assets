#!/usr/bin/env python3
"""更新 data/stocks.json 與 data/stocks.js（上市＋上櫃每日收盤價，合併成一份）

用法：python tools/update_stocks.py
- 上市：https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL（失敗時退回同站 CSV）
- 上櫃：https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes
只用 Python 標準庫。上市抓取失敗或資料筆數過少時不會寫檔，既有資料保持不變。
"""
import argparse, csv, io, json, re, ssl, sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request, urlopen

TW = timezone(timedelta(hours=8))  # 台灣時間（排程主機多為 UTC，日期與 15:00 判斷必須用台灣時區）
ROOT = Path(__file__).resolve().parent.parent
TWSE_URL = "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL"
TWSE_CSV = "https://www.twse.com.tw/exchangeReport/STOCK_DAY_ALL?response=open_data"
TPEX_URL = "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes"


def http_get(url, timeout=30):
    req = Request(url, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) FernHeartAssets/4.0",
                                "Accept": "*/*", "Referer": "https://www.twse.com.tw/"})
    try:
        with urlopen(req, timeout=timeout) as r:
            return r.read()
    except URLError as e:
        # 部分 Python 版本會因政府網站憑證缺少欄位而驗證失敗；僅對公開行情資料退而不驗證
        if isinstance(getattr(e, "reason", None), ssl.SSLError):
            print("[warn] SSL 驗證失敗，改用未驗證連線：", url, file=sys.stderr)
            with urlopen(req, timeout=timeout, context=ssl._create_unverified_context()) as r:
                return r.read()
        raise


def num(s):
    try:
        return float(str(s).replace(",", "").strip())
    except ValueError:
        return None


def decode(raw):
    for enc in ("utf-8-sig", "big5"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            pass
    return raw.decode("utf-8", "replace")


def pick(d, *keys):
    for k in keys:
        if d.get(k) not in (None, ""):
            return d[k]
    return None


def parse_date(v):
    """民國 7 碼（1141017）或西元 8 碼；格式不符回傳 None"""
    g = re.sub(r"\D", "", str(v or ""))
    try:
        if len(g) == 7:
            return date(int(g[:3]) + 1911, int(g[3:5]), int(g[5:]))
        if len(g) == 8:
            return date(int(g[:4]), int(g[4:6]), int(g[6:]))
    except ValueError:
        pass
    return None


def estimate_trade_date(now):
    """推估最近交易日：15:00 前視為尚未收盤更新，並跳過週末（無法得知國定假日）"""
    d = now.date() - timedelta(days=1 if now.hour < 15 else 0)
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d


def fetch_twse(stocks):
    errors = []
    try:
        for d in json.loads(decode(http_get(TWSE_URL))):
            code = str(pick(d, "Code", "證券代號") or "").strip()
            if code:
                stocks[code] = {"name": str(pick(d, "Name", "證券名稱") or "").strip(),
                                "close": num(pick(d, "ClosingPrice", "收盤價")), "change": num(pick(d, "Change", "漲跌價差")),
                                "volume": num(pick(d, "TradeVolume", "成交股數")), "market": "上市"}
        if stocks:
            return
        errors.append("JSON：沒有資料")
    except Exception as e:
        errors.append(f"JSON：{e}")
        print("[warn] 上市 JSON 失敗，改用 CSV 備援：", e, file=sys.stderr)
    try:
        for r in csv.reader(io.StringIO(decode(http_get(TWSE_CSV)))):
            r = [c.strip() for c in r]
            if len(r) >= 9 and r[0] and r[0] not in ("證券代號", "Code"):
                stocks[r[0]] = {"name": r[1], "close": num(r[7]), "change": num(r[8]), "volume": num(r[2]), "market": "上市"}
        if stocks:
            return
        errors.append("CSV：沒有資料")
    except Exception as e:
        errors.append(f"CSV：{e}")
    raise RuntimeError("；".join(errors))


def fetch_tpex(stocks):
    n, td = 0, None
    for d in json.loads(decode(http_get(TPEX_URL))):
        td = td or parse_date(pick(d, "Date", "日期"))
        code = str(pick(d, "SecuritiesCompanyCode", "Code", "代號") or "").strip()
        if code and code not in stocks:
            stocks[code] = {"name": str(pick(d, "CompanyName", "Name", "名稱") or "").strip(),
                            "close": num(pick(d, "Close", "ClosingPrice", "收盤")), "change": num(pick(d, "Change", "漲跌")),
                            "volume": num(pick(d, "TradingShares", "TradeVolume", "成交股數")), "market": "上櫃"}
            n += 1
    if n == 0:
        raise ValueError("沒有解析到任何上櫃資料")
    return td


def build(old_stocks=None):
    stocks, warnings, tpex_date = {}, [], None
    fetch_twse(stocks)  # 失敗就丟出錯誤，不寫檔
    try:
        tpex_date = fetch_tpex(stocks)
    except Exception as e:
        warnings.append(f"上櫃資料取得失敗：{e}")
        kept = 0  # 沿用舊的上櫃資料，避免 00864B 這類標的整批消失
        for c, v in (old_stocks or {}).items():
            if v.get("market") == "上櫃" and c not in stocks:
                stocks[c] = v
                kept += 1
        if kept:
            warnings.append(f"已沿用舊的上櫃資料 {kept} 檔（價格可能不是最新）")
    now = datetime.now(TW)
    if tpex_date and tpex_date <= now.date() and (now.date() - tpex_date).days <= 10:
        trade_date, src = tpex_date, "tpex"
    else:
        trade_date, src = estimate_trade_date(now), "estimate"
    return {"fetched_at": now.isoformat(timespec="seconds"), "trade_date": trade_date.isoformat(),
            "trade_date_source": src, "count": len(stocks),
            "sources": {m: sum(1 for v in stocks.values() if v["market"] == m) for m in ("上市", "上櫃")},
            "warnings": warnings, "stocks": stocks}


def main():
    p = argparse.ArgumentParser(description="更新 FernHeart Assets 股價資料")
    p.add_argument("--out", default=str(ROOT / "data"), help="輸出資料夾（預設 data/）")
    p.add_argument("--min-count", type=int, default=300, help="資料筆數低於此值視為異常、不覆蓋既有檔案")
    a = p.parse_args()
    out = Path(a.out)
    try:
        old = json.loads((out / "stocks.json").read_text(encoding="utf-8")).get("stocks", {})
    except (OSError, ValueError):
        old = {}
    try:
        data = build(old)
    except Exception as e:
        sys.exit(f"更新失敗，既有資料未變動：{e}")
    if data["count"] < a.min_count:
        sys.exit(f"資料筆數過少（{data['count']} < {a.min_count}），既有資料未變動")
    out.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (out / "stocks.json").write_text(text, encoding="utf-8")
    (out / "stocks.js").write_text("window.FH_STOCKS=" + text + ";\n", encoding="utf-8")  # 讓雙擊開啟（file://）也能讀取
    print(f"完成：{data['count']} 檔（上市 {data['sources']['上市']}／上櫃 {data['sources']['上櫃']}），收盤價日期 {data['trade_date']}（{data['trade_date_source']}）")
    for w in data["warnings"]:
        print("[warn]", w)


if __name__ == "__main__":
    main()
