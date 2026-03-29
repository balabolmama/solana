#!/usr/bin/env python3
"""
AI Market Signal Agent
======================
Получает рыночный сигнал из аргументов командной строки,
анализирует его через Gemini API (или с fallback-моком),
и выводит строго JSON в stdout:
  {"new_rate": <int>, "reasoning": "<string>"}

Использование:
  python ai_agent.py "Fed raised rates unexpectedly"
"""

import sys
import json
import os
import random

# ─── Gemini SDK (опционально) ─────────────────────────────────────────────────
try:
    import google.generativeai as genai
    GEMINI_AVAILABLE = True
except ImportError:
    GEMINI_AVAILABLE = False


# ─── Конфигурация ─────────────────────────────────────────────────────────────

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
MODEL_NAME = "gemini-1.5-pro"

# Диапазон ставок в basis points (1 bp = 0.01%)
# 100  = 1.00% | 500  = 5.00% | 1500 = 15.00%
RATE_MIN = 100
RATE_MAX = 2000


# ─── Core Logic ───────────────────────────────────────────────────────────────

def build_prompt(signal: str) -> str:
    """Формирует промпт для Gemini с требованием строго JSON-ответа."""
    return f"""You are a quantitative central bank AI system.
Your role: analyze a market event and decide the new benchmark interest rate.

Current date: March 2026. Current market context: Post-Alpenglow Solana era, crypto markets are volatile.

Market event received: "{signal}"

Rules:
- Rate is expressed in basis points (integer). 1% = 100 basis points.
- Valid range: {RATE_MIN} to {RATE_MAX} basis points.
- Be decisive. Your reasoning must be 1-2 sentences max.

Respond ONLY with valid JSON, no markdown, no code blocks:
{{"new_rate": <integer>, "reasoning": "<string>"}}"""


def query_gemini(signal: str) -> dict:
    """Вызывает Gemini API и парсит ответ."""
    genai.configure(api_key=GEMINI_API_KEY)
    model = genai.GenerativeModel(
        model_name=MODEL_NAME,
        generation_config={
            "temperature": 0.7,
            "response_mime_type": "application/json",
        }
    )
    response = model.generate_content(build_prompt(signal))
    raw_text = response.text.strip()

    # Убираем возможные markdown-блоки если модель добавила их
    if raw_text.startswith("```"):
        raw_text = raw_text.split("```")[1]
        if raw_text.startswith("json"):
            raw_text = raw_text[4:]
    
    result = json.loads(raw_text)
    return result


def mock_analysis(signal: str) -> dict:
    """
    Fallback-мок для демонстрации без реального API-ключа.
    Эмулирует умный анализ через детерминированные правила по ключевым словам.
    """
    signal_lower = signal.lower()
    
    # Словарь паттернов -> мультипликатор
    rate_factors = {
        ("crash", "collapse", "crisis", "panic"): (1.6, 1.9, "Systemic market panic detected. Raising emergency rates to stabilize capital flight."),
        ("inflation", "hyperinflation", "soaring prices"): (1.3, 1.6, "Inflationary pressure signals require a hawkish rate adjustment to protect purchasing power."),
        ("fed", "federal reserve", "rate hike"): (1.2, 1.4, "Fed policy shift received. Aligning with new monetary tightening cycle."),
        ("recession", "gdp", "contraction", "slowdown"): (0.5, 0.75, "Recessionary signals detected. Cutting rates to stimulate economic activity."),
        ("bull", "boom", "recovery", "growth"): (0.8, 1.0, "Bullish macro conditions allow moderate rate reduction to fuel expansion."),
        ("stablecoin", "depeg", "depegged"): (1.4, 1.7, "Stablecoin depeg event introduces DeFi systemic risk. Raising rates defensively."),
        ("war", "conflict", "geopolitic"): (1.1, 1.35, "Geopolitical risk premium demands a conservative rate increase."),
    }
    
    base_rate = 500  # 5.00% default
    chosen_factor_min, chosen_factor_max = 0.9, 1.1
    chosen_reasoning = "No dominant pattern detected. Applying moderate rate adjustment based on market equilibrium model."

    for keywords, (f_min, f_max, reasoning) in rate_factors.items():
        if any(kw in signal_lower for kw in keywords):
            chosen_factor_min, chosen_factor_max = f_min, f_max
            chosen_reasoning = reasoning
            break

    factor = random.uniform(chosen_factor_min, chosen_factor_max)
    new_rate = int(base_rate * factor)
    new_rate = max(RATE_MIN, min(RATE_MAX, new_rate))  # clamp

    return {
        "new_rate": new_rate,
        "reasoning": f"[MOCK AI] {chosen_reasoning} New rate set to {new_rate/100:.2f}% ({new_rate} bps)."
    }


def analyze_signal(signal: str) -> dict:
    """Главный роутер: реальный Gemini или мок."""
    if GEMINI_AVAILABLE and GEMINI_API_KEY:
        try:
            result = query_gemini(signal)
            # Валидация и clamp ответа от Gemini
            result["new_rate"] = max(RATE_MIN, min(RATE_MAX, int(result["new_rate"])))
            return result
        except Exception as e:
            # На хакатоне не падаем — тихо откатываемся к моку
            sys.stderr.write(f"[AI Agent] Gemini call failed: {e}. Using mock fallback.\n")
            return mock_analysis(signal)
    else:
        sys.stderr.write("[AI Agent] No Gemini API key found. Using mock analysis.\n")
        return mock_analysis(signal)


# ─── Entry Point ──────────────────────────────────────────────────────────────

if __name__ == "__main__":
    if len(sys.argv) < 2:
        # Дефолтный сигнал для тестирования без аргументов
        signal = "Random market volatility event"
    else:
        signal = " ".join(sys.argv[1:])

    result = analyze_signal(signal)
    
    # КРИТИЧНО: выводим ТОЛЬКО JSON в stdout — Node.js парсит именно это
    print(json.dumps(result))
