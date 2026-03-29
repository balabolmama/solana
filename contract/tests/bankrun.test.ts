import * as anchor from "@coral-xyz/anchor";
import { BankrunProvider, startAnchor } from "anchor-bankrun";
import { BanksClient, ProgramTestContext } from "solana-bankrun";
import { PublicKey, Keypair } from "@solana/web3.js";
import { Program } from "@coral-xyz/anchor";
import { BridgeContract } from "../target/types/bridge_contract";
import { expect } from "chai";
import BN from "bn.js";

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Находит PDA GlobalState детерминированно (тот же seed что в контракте) */
function findGlobalStatePDA(programId: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("global_state")],
    programId
  );
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("bridge_contract (Bankrun)", () => {
  let context: ProgramTestContext;
  let provider: BankrunProvider;
  let program: Program<BridgeContract>;
  let admin: Keypair;
  let globalStatePDA: PublicKey;

  before(async () => {
    admin = Keypair.generate();

    // Запускаем локальную цепочку через Bankrun (мгновенно, без Devnet RPC)
    context = await startAnchor(
      "../contract",
      [],
      [
        {
          address: admin.publicKey,
          info: {
            lamports: 10_000_000_000, // 10 SOL для оплаты транзакций
            data: Buffer.alloc(0),
            owner: anchor.web3.SystemProgram.programId,
            executable: false,
          },
        },
      ]
    );

    provider = new BankrunProvider(context);
    anchor.setProvider(provider);
    program = anchor.workspace.BridgeContract as Program<BridgeContract>;

    [globalStatePDA] = findGlobalStatePDA(program.programId);
  });

  // ─── Test 1: Инициализация ──────────────────────────────────────────────────

  it("initialize: создает GlobalState с начальной ставкой 500 (5.00%)", async () => {
    const initialRate = new BN(500); // 500 basis points = 5.00%

    await program.methods
      .initialize(initialRate)
      .accounts({
        globalState: globalStatePDA,
        admin: admin.publicKey,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([admin])
      .rpc();

    const state = await program.account.globalState.fetch(globalStatePDA);
    expect(state.admin.toBase58()).to.equal(admin.publicKey.toBase58());
    expect(state.currentInterestRate.toNumber()).to.equal(500);
    expect(state.lastUpdate.toNumber()).to.be.greaterThan(0);

    console.log("✅ GlobalState initialized. Rate:", state.currentInterestRate.toNumber());
  });

  // ─── Test 2: Успешное обновление ────────────────────────────────────────────

  it("update_rate: admin может обновить ставку до 750 (7.50%)", async () => {
    const newRate = new BN(750);

    await program.methods
      .updateRate(newRate)
      .accounts({
        globalState: globalStatePDA,
        admin: admin.publicKey,
      })
      .signers([admin])
      .rpc();

    const state = await program.account.globalState.fetch(globalStatePDA);
    expect(state.currentInterestRate.toNumber()).to.equal(750);

    console.log("✅ Rate updated to:", state.currentInterestRate.toNumber());
  });

  // ─── Test 3: Безопасность — отказ не-admin ─────────────────────────────────

  it("update_rate: отклоняет транзакцию от не-admin (проверка has_one)", async () => {
    const attacker = Keypair.generate();
    const attackRate = new BN(9999);

    // Пополняем баланс атакующего (чтоб транзакция не упала по другой причине)
    context.setAccount(attacker.publicKey, {
      lamports: 1_000_000_000,
      data: Buffer.alloc(0),
      owner: anchor.web3.SystemProgram.programId,
      executable: false,
    });

    try {
      await program.methods
        .updateRate(attackRate)
        .accounts({
          globalState: globalStatePDA,
          admin: attacker.publicKey, // неверный admin
        })
        .signers([attacker])
        .rpc();

      // Если дошли сюда — тест провален
      expect.fail("Транзакция от не-admin должна была быть отклонена!");
    } catch (err: any) {
      // Ожидаем ошибку Anchor (has_one = admin нарушен)
      expect(err).to.exist;
      console.log("✅ Атака отражена. Ошибка:", err.message?.slice(0, 80));
    }

    // Убеждаемся, что ставка НЕ изменилась
    const state = await program.account.globalState.fetch(globalStatePDA);
    expect(state.currentInterestRate.toNumber()).to.equal(750);
  });
});
