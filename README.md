# FernHeart Assets v4（靜態版）

純前端、不需要伺服器。配置與走勢紀錄只存在使用者自己的瀏覽器。

## 檔案結構
- `index.html` `app.js` `style.css`：網頁本體
- `manifest.json` `sw.js` `icon-*.png`：PWA（可安裝、離線開啟）
- `data/stocks.js` `data/stocks.json`：上市＋上櫃收盤價（由更新腳本產生）
- `tools/update_stocks.py`：下載股價並產生上述兩個檔案（只用 Python 標準庫）
- `.github/workflows/update-stocks.yml`：GitHub Actions 每個交易日 17:00（台灣時間）自動更新

## 本機使用（離線）
1. 先更新一次股價：Windows 雙擊 `update_stocks.bat`，macOS/Linux 執行 `./update_stocks.sh`（需 Python 3，且要連網）。
2. 雙擊 `index.html` 即可使用，不需要任何伺服器。
3. 之後要更新股價，重跑步驟 1，再按網頁右上角「重新載入股價」。

`file://` 開啟時無法使用 PWA 安裝與離線快取；要安裝成 App，請用 `python -m http.server 8000` 後開 `http://127.0.0.1:8000`。

## 部署到免費平台
**GitHub Pages**：把整個資料夾推上 GitHub 儲存庫 → Settings → Pages → 選 main 分支的根目錄。
**Cloudflare Pages / Netlify**：連結儲存庫，不需要建置指令，輸出資料夾填根目錄。
自動更新：Actions 頁面可手動執行 *Update stocks*；請確認儲存庫的 Settings → Actions → Workflow permissions 為「Read and write」。

## 備份
右下方「匯出備份／匯入備份」。換瀏覽器、換裝置或清除網站資料前請先匯出。

## 注意
- 資料來源為證交所、櫃買中心公開資料；請維持合理更新頻率（每日一次即可），並保留網站上的免責聲明。
- 若 GitHub Actions 抓不到資料（來源網站可能限制海外 IP），更新腳本會失敗而不會覆蓋舊資料；可改在本機執行更新腳本後再推送。
- GitHub 對長期沒有活動的儲存庫，可能自動停用排程，請定期檢查。
