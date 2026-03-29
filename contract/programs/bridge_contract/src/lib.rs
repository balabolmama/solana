use anchor_lang::prelude::*;

declare_id!("11111111111111111111111111111111");

#[program]
pub mod bridge_contract {
    use super::*;

    /// Инициализирует глобальный PDA-аккаунт GlobalState.
    /// Задает начальную ставку и привязывает admin к публичному ключу подписанта.
    pub fn initialize(ctx: Context<Initialize>, initial_rate: u64) -> Result<()> {
        let state = &mut ctx.accounts.global_state;
        state.admin = ctx.accounts.admin.key();
        state.current_interest_rate = initial_rate;
        state.last_update = Clock::get()?.unix_timestamp;
        msg!("GlobalState initialized. Admin: {}. Initial rate: {}", state.admin, state.current_interest_rate);
        Ok(())
    }

    /// Обновляет процентную ставку в GlobalState.
    /// Проверка того, что вызвавший является admin, выполняется ДЕКЛАРАТИВНО
    /// в #[derive(Accounts)] через has_one = admin (стандарт Anchor 0.32+).
    pub fn update_rate(ctx: Context<UpdateRate>, new_rate: u64) -> Result<()> {
        let state = &mut ctx.accounts.global_state;
        let old_rate = state.current_interest_rate;
        state.current_interest_rate = new_rate;
        state.last_update = Clock::get()?.unix_timestamp;
        msg!(
            "Rate updated: {} -> {}. Timestamp: {}",
            old_rate,
            new_rate,
            state.last_update
        );
        Ok(())
    }
}

// =============================================================================
// ACCOUNT STRUCTS
// =============================================================================

/// Главный аккаунт протокола. Хранится как PDA с фиксированным seed.
/// Seed b"global_state" позволяет фронтенду и бэкенду находить его детерминированно
/// без необходимости передавать публичный ключ.
#[account]
pub struct GlobalState {
    /// Публичный ключ аккаунта, имеющего право вызывать update_rate.
    /// Фактически это keypair бэкенда (Bridge).
    pub admin: Pubkey,
    /// Текущая процентная ставка (basis points, 1% = 100).
    /// Тип u64 — нет дробей на блокчейне, scale на стороне UI.
    pub current_interest_rate: u64,
    /// Unix-таймстамп последнего обновления (для отображения в UI).
    pub last_update: i64,
}

impl GlobalState {
    /// Размер аккаунта:
    /// 8  — discriminator (Anchor)
    /// 32 — admin: Pubkey
    /// 8  — current_interest_rate: u64
    /// 8  — last_update: i64
    pub const LEN: usize = 8 + 32 + 8 + 8;
}

// =============================================================================
// CONTEXTS
// =============================================================================

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(
        init,
        payer = admin,
        space = GlobalState::LEN,
        seeds = [b"global_state"],
        bump
    )]
    pub global_state: Account<'info, GlobalState>,

    /// Тот, кто платит за инициализацию аккаунта и становится admin.
    /// В проекте это keypair бэкенда (Bridge).
    #[account(mut)]
    pub admin: Signer<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateRate<'info> {
    #[account(
        mut,
        seeds = [b"global_state"],
        bump,
        // DECLARATIVE ADMIN CHECK (Anchor 0.32+ style):
        // Это единственная строка кода, которая проверяет:
        // 1. global_state.admin == admin.key()
        // 2. admin является Signer транзакции
        // Ручные проверки в теле функции — антипаттерн в Anchor 0.32+.
        has_one = admin @ ErrorCode::Unauthorized
    )]
    pub global_state: Account<'info, GlobalState>,

    pub admin: Signer<'info>,
}

// =============================================================================
// ERRORS
// =============================================================================

#[error_code]
pub enum ErrorCode {
    #[msg("Unauthorized: only the admin can update the rate.")]
    Unauthorized,
}
