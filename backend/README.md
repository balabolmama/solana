# Backend Setup & Quick Start

## Установка зависимостей

```bash
cd backend
npm install
```

## Настройка окружения

Скопируй `.env.example` в `.env` и заполни значения:
```bash
cp .env.example .env
```

Обязательные переменные:
```
SOLANA_RPC_URL=https://api.devnet.solana.com
ADMIN_KEYPAIR_PATH=./admin-keypair.json
PORT=4000
GEMINI_API_KEY=your_real_key_here   # Опционально — без него работает мок
PROGRAM_ID=<твой Program ID после anchor build>
```

## Получение Program ID

После `cd contract && anchor build` скопируй Program ID из вывода или:
```bash
anchor keys list
```
Вставь его в `.env` как `PROGRAM_ID=...` и также в `contract/Anchor.toml` и `contract/programs/bridge_contract/src/lib.rs` (строка `declare_id!("...")`).

## Запуск бэкенда

```bash
cd backend
npm run dev
```

## Первичная инициализация (один раз)

Создает GlobalState PDA на Devnet. Запустить ОДИН раз после деплоя контракта:
```bash
curl -X POST http://localhost:4000/api/initialize -H "Content-Type: application/json" -d '{"initialRate": 500}'
```

## Тест AI агента отдельно

```bash
cd backend
python ai_agent.py "Federal Reserve announces emergency rate hike"
# Вывод: {"new_rate": 820, "reasoning": "..."}
```

## Тест полной связки

```bash
curl -X POST http://localhost:4000/api/trigger-signal \
  -H "Content-Type: application/json" \
  -d '{"signal": "Crypto market crash: BTC down 40%"}'
```
