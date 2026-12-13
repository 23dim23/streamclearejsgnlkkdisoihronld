# Запуск сервера видеопотоков ClearStream на вашем ПК (для тестов)

Этот локальный сервер использует **FastAPI + yt-dlp** и отдаёт прямой MP4-поток через встроенный прокси (`/api/proxy`) с поддержкой перемотки (`Range 206`), **Picture-in-Picture (окно в окне)** и **фонового прослушивания**.

---

## Шаг 1. Что нужно установить на ПК

1. **Python 3.10+** — скачайте с [python.org](https://www.python.org/downloads/)  
   *(На Windows при установке обязательно поставьте галочку **Add Python to PATH**).*
2. **Deno** (или **Node.js 22+**) — нужен для `yt-dlp`, чтобы YouTube отдавал прямые MP4-потоки:
   - **Windows (PowerShell):**
     ```powershell
     winget install --id DenoLand.Deno
     ```
3. **cloudflared** (бесплатный туннель от Cloudflare без покупки домена):
   - **Windows (PowerShell):**
     ```powershell
     winget install --id Cloudflare.cloudflared
     ```
   - **macOS (Homebrew):**
     ```bash
     brew install cloudflared
     ```

---

## Шаг 2. Установка зависимостей проекта

Откройте терминал (PowerShell / Terminal) и перейдите в папку `backend`:

```bash
cd путь_к_проекту/backend
python -m pip install -U -r requirements.txt
```

*(Если на macOS/Linux команда `python` не найдена, используйте `python3`; на Windows часто работает `py`.)*

---

## Шаг 3. Запуск сервера (2 окна терминала)

### Окно 1 — запускаем сервер yt-dlp
```bash
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```
После запуска проверьте в браузере на ПК: откройте `http://127.0.0.1:8000/health` — должно появиться `{"status":"ok",...}`.

### Окно 2 — открываем HTTPS-туннель для телефона и Telegram
```bash
cloudflared tunnel --url http://localhost:8000
```
В консоли появится временный HTTPS-адрес вида:
```text
https://random-words-here.trycloudflare.com
```
*(Пока оба окна открыты — ваш сервер доступен с телефона и из Telegram Mini App.)*

> **Если `cloudflared` закрывает соединение (`wsarecv: An existing connection was forcibly closed`):**  
> Провайдер или DNS блокирует `api.trycloudflare.com`. Используйте **Pinggy** через встроенный в Windows/macOS `ssh` (обязательно с `127.0.0.1` и `x:passpreflight`, чтобы не сбрасывались CORS-запросы):
> ```powershell
> ssh -p 443 -R0:127.0.0.1:8000 a.pinggy.io x:passpreflight
> ```
> *(Когда попросит пароль — просто нажмите Enter, затем скопируйте выданную ссылку `https://....run.pinggy-free.link`.)*  
> Запасной вариант (`localhost.run`): `ssh -R 80:127.0.0.1:8000 nokey@localhost.run`

---

## Шаг 4. Подключение к ClearStream без пересборки сайта

1. Откройте **ClearStream** на телефоне или в Telegram.
2. Перейдите во вкладку **Настройки** → блок **«Тестовый сервер потоков (yt-dlp)»**.
3. Вставьте ваш адрес `https://....trycloudflare.com` и нажмите **Сохранить**.
4. Нажмите **Проверить** — статус должен стать зелёным (**Сервер подключён**).

Теперь при открытии любого ролика по поиску или ссылке YouTube видео пойдёт напрямую через ваш ПК, и вы сможете протестировать **«Окно в окне» (PiP)** и **сворачивание шторки**!

> **Совет на случай ошибки 403 / проверки на бота от YouTube:**  
> Положите файл `cookies.txt` (экспорт cookies вашего аккаунта YouTube из браузера) в папку `backend/` рядом с `main.py` — сервер подхватит его автоматически.
