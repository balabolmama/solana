import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import * as fs from "fs";
import * as path from "path";
import { spawn } from "child_process";
import {
  Connection,
  Keypair,
  PublicKey,
  clusterApiUrl,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
import { Program, AnchorProvider, BN, Idl } from "@coral-xyz/anchor";
import dotenv from "dotenv";

dotenv.config();

// ─── CONFIG ───────────────────────────────────────────────────────────────────

const PORT = parseInt(process.env.PORT || "4000", 10);
const RPC_URL = process.env.SOLANA_RPC_URL || clusterApiUrl("devnet");
const KEYPAIR_PATH = path.resolve(
  __dirname,
  "..",
  process.env.ADMIN_KEYPAIR_PATH || "admin-keypair.json"
);
const AI_SCRIPT_PATH = path.resolve(__dirname, "..", "ai_agent.py");

// ВАЖНО: Обновить после `anchor build` (команда: `anchor keys list`)
const PROGRAM_ID = new PublicKey(
  process.env.PROGRAM_ID || "11111111111111111111111111111111"
);

// ─── IDL (соответствует нашему bridge_contract/src/lib.rs) ───────────────────
// Этот IDL сгенерирован вручную для MVP. После `anchor build`
// заменить на автоматически сгенерированный из target/idl/bridge_contract.json

const IDL: Idl = {
  address: PROGRAM_ID.toBase58(),
  metadata: { name: "bridge_contract", version: "0.1.0", spec: "0.1.0" },
  instructions: [
    {
      name: "initialize",
      discriminator: [175, 175, 109, 31, 13, 152, 155, 237],
      accounts: [
        { name: "globalState", writable: true, pda: { seeds: [{ kind: "const", value: [103, 108, 111, 98, 97, 108, 95, 115, 116, 97, 116, 101] }] } },
        { name: "admin", writable: true, signer: true },
        { name: "systemProgram", address: "11111111111111111111111111111111" },
      ],
      args: [{ name: "initialRate", type: "u64" }],
    },
    {
      name: "updateRate",
      discriminator: [105, 55, 188, 62, 173, 197, 93, 95],
      accounts: [
        { name: "globalState", writable: true, pda: { seeds: [{ kind: "const", value: [103, 108, 111, 98, 97, 108, 95, 115, 116, 97, 116, 101] }] } },
        { name: "admin", signer: true },
      ],
      args: [{ name: "newRate", type: "u64" }],
    },
  ],
  accounts: [
    {
      name: "GlobalState",
      discriminator: [163, 46, 74, 168, 216, 123, 133, 98],
    },
  ],
  types: [
    {
      name: "GlobalState",
      type: {
        kind: "struct",
        fields: [
          { name: "admin", type: "pubkey" },
          { name: "currentInterestRate", type: "u64" },
          { name: "lastUpdate", type: "i64" },
        ],
      },
    },
  ],
  errors: [
    { code: 6000, name: "Unauthorized", msg: "Unauthorized: only the admin can update the rate." },
  ],
} as unknown as Idl;

// ─── SETUP: Solana Connection & Anchor Program ────────────────────────────────

function loadAdminKeypair(): Keypair {
  try {
    const raw = fs.readFileSync(KEYPAIR_PATH, "utf-8");
    const secretKeyArray: number[] = JSON.parse(raw);
    return Keypair.fromSecretKey(Uint8Array.from(secretKeyArray));
  } catch (err) {
    console.error(`❌ Failed to load keypair from ${KEYPAIR_PATH}:`, err);
    process.exit(1);
  }
}

function findGlobalStatePDA(): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("global_state")],
    PROGRAM_ID
  );
}

function createProgram(adminKeypair: Keypair): Program {
  const connection = new Connection(RPC_URL, "confirmed");
  const wallet = new anchor.Wallet(adminKeypair);
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);
  return new Program(IDL, provider);
}

// ─── AI AGENT INTEGRATION ─────────────────────────────────────────────────────

interface AiResult {
  new_rate: number;
  reasoning: string;
}

function runAiAgent(signal: string): Promise<AiResult> {
  return new Promise((resolve, reject) => {
    console.log(`🤖 Spawning AI agent with signal: "${signal}"`);

    // Передаем сигнал как аргумент командной строки (sys.argv[1])
    const pythonProcess = spawn("python", [AI_SCRIPT_PATH, signal], {
      env: {
        ...process.env,
        // Передаем Gemini API ключ в Python-окружение
        GEMINI_API_KEY: process.env.GEMINI_API_KEY || "",
      },
    });

    let stdoutData = "";
    let stderrData = "";

    // Собираем только stdout — там будет чистый JSON
    pythonProcess.stdout.on("data", (data: Buffer) => {
      stdoutData += data.toString();
    });

    // stderr — логи/предупреждения Python, не JSON
    pythonProcess.stderr.on("data", (data: Buffer) => {
      stderrData += data.toString();
      console.log(`🐍 [AI stderr]: ${data.toString().trim()}`);
    });

    pythonProcess.on("close", (code: number) => {
      if (code !== 0) {
        return reject(new Error(`AI agent exited with code ${code}. stderr: ${stderrData}`));
      }

      try {
        const result: AiResult = JSON.parse(stdoutData.trim());
        console.log(`✅ AI result: rate=${result.new_rate}, reasoning="${result.reasoning.slice(0, 60)}..."`);
        resolve(result);
      } catch (parseErr) {
        reject(new Error(`Failed to parse AI JSON output: "${stdoutData}"`));
      }
    });

    pythonProcess.on("error", (err: Error) => {
      reject(new Error(`Failed to spawn Python: ${err.message}. Is Python installed?`));
    });

    // Таймаут 30 сек на случай зависания Gemini API
    setTimeout(() => {
      pythonProcess.kill();
      reject(new Error("AI agent timed out after 30 seconds."));
    }, 30_000);
  });
}

// ─── SOLANA TRANSACTION ───────────────────────────────────────────────────────

async function sendUpdateRateTransaction(
  program: Program,
  adminKeypair: Keypair,
  newRate: number
): Promise<string> {
  const [globalStatePDA] = findGlobalStatePDA();

  console.log(`📡 Sending update_rate tx. PDA: ${globalStatePDA.toBase58()}, newRate: ${newRate}`);

  // BN используется для безопасной работы с u64 в JavaScript
  // (Number.MAX_SAFE_INTEGER < u64.MAX - можно потерять точность без BN)
  const txSignature = await (program.methods as any)
    .updateRate(new BN(newRate))
    .accounts({
      globalState: globalStatePDA,
      admin: adminKeypair.publicKey,
    })
    .signers([adminKeypair])
    .rpc();

  console.log(`✅ Transaction confirmed! Signature: ${txSignature}`);
  return txSignature;
}

async function fetchCurrentRate(program: Program): Promise<number | null> {
  try {
    const [globalStatePDA] = findGlobalStatePDA();
    const state = await (program.account as any).globalState.fetch(globalStatePDA);
    return (state.currentInterestRate as BN).toNumber();
  } catch {
    return null; // Аккаунт ещё не инициализирован
  }
}

// ─── EXPRESS APP ──────────────────────────────────────────────────────────────

const app = express();
app.use(express.json());
app.use(cors({ origin: "*" })); // В проде ограничить по домену

// Инициализируем Solana один раз при старте
const adminKeypair = loadAdminKeypair();
const program = createProgram(adminKeypair);
const [globalStatePDA] = findGlobalStatePDA();

console.log(`\n🔑 Admin Public Key: ${adminKeypair.publicKey.toBase58()}`);
console.log(`📌 GlobalState PDA:  ${globalStatePDA.toBase58()}`);
console.log(`🌐 RPC Endpoint:     ${RPC_URL}\n`);

// ─── ROUTES ───────────────────────────────────────────────────────────────────

/**
 * GET /api/state
 * Читает текущее состояние GlobalState PDA напрямую из Solana.
 * Фронтенд вызывает это для получения актуальной ставки ПОСЛЕ подтверждения Tx.
 */
app.get("/api/state", async (_req: Request, res: Response) => {
  try {
    const state = await (program.account as any).globalState.fetch(globalStatePDA);
    res.json({
      admin: (state.admin as PublicKey).toBase58(),
      currentInterestRate: (state.currentInterestRate as BN).toNumber(),
      lastUpdate: (state.lastUpdate as BN).toNumber(),
      pdaAddress: globalStatePDA.toBase58(),
    });
  } catch (err: any) {
    // Аккаунт не инициализирован — нормально на начальном этапе
    if (err.message?.includes("Account does not exist")) {
      res.status(404).json({ error: "GlobalState not initialized yet. Run initialize." });
    } else {
      res.status(500).json({ error: err.message });
    }
  }
});

/**
 * POST /api/trigger-signal
 * Главный endpoint. Получает рыночный сигнал от фронтенда,
 * запускает AI-агент, и публикует результат в Solana.
 *
 * Body: { "signal": "Fed raised interest rates unexpectedly" }
 * Response: { txSignature, aiResult, newRate }
 */
app.post("/api/trigger-signal", async (req: Request, res: Response) => {
  const { signal } = req.body as { signal?: string };

  if (!signal || typeof signal !== "string" || signal.trim() === "") {
    res.status(400).json({ error: "Request body must include a non-empty 'signal' string." });
    return;
  }

  const cleanSignal = signal.trim().slice(0, 500); // Ограничение длины

  try {
    // Шаг 1: Запускаем Python AI-агент
    const aiResult = await runAiAgent(cleanSignal);

    // Шаг 2: Отправляем транзакцию update_rate в Solana
    const txSignature = await sendUpdateRateTransaction(
      program,
      adminKeypair,
      aiResult.new_rate
    );

    // Шаг 3: Возвращаем всё фронтенду
    res.json({
      success: true,
      signal: cleanSignal,
      aiResult,
      newRate: aiResult.new_rate,
      txSignature,
      explorerUrl: `https://explorer.solana.com/tx/${txSignature}?cluster=devnet`,
    });
  } catch (err: any) {
    console.error("❌ Error in /api/trigger-signal:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/initialize
 * Разовый эндпоинт для создания GlobalState PDA.
 * Вызвать один раз после деплоя контракта.
 *
 * Body: { "initialRate": 500 }  (basis points, default = 500 = 5.00%)
 */
app.post("/api/initialize", async (req: Request, res: Response) => {
  const { initialRate = 500 } = req.body as { initialRate?: number };

  try {
    const txSignature = await (program.methods as any)
      .initialize(new BN(initialRate))
      .accounts({
        globalState: globalStatePDA,
        admin: adminKeypair.publicKey,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([adminKeypair])
      .rpc();

    res.json({
      success: true,
      txSignature,
      initialRate,
      pda: globalStatePDA.toBase58(),
      explorerUrl: `https://explorer.solana.com/tx/${txSignature}?cluster=devnet`,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─── 404 & ERROR HANDLER ──────────────────────────────────────────────────────

app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: "Route not found" });
});

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

// ─── START ────────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`🚀 Backend Bridge running on http://localhost:${PORT}`);
  console.log(`   Endpoints:`);
  console.log(`   GET  /api/state`);
  console.log(`   POST /api/trigger-signal  { signal: "..." }`);
  console.log(`   POST /api/initialize      { initialRate: 500 }`);
});
