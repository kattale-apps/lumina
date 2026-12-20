import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Issued quotations lapse at the end of their validity, which frees their stock holds.
crons.interval("expire quotations", { hours: 1 }, internal.quotations.expireDue, {});

// Sign-ups whose email or SMS code was never typed free up the email or number again.
crons.interval("delete abandoned sign-ups", { minutes: 15 }, internal.verification.deleteAbandonedSignUps, {});

// Visitor history never linked to an account is deleted after 90 days.
crons.interval("delete old visitor history", { hours: 24 }, internal.visits.deleteOldUnlinked, {});

// Stock Finance: delivered units past the return window are settled into wallets.
crons.interval("stock finance settlement", { minutes: 15 }, internal.financedStock.settleDue, {});

// Withdrawals not confirmed by their owner in time go back into the wallet.
crons.interval("expire unconfirmed withdrawals", { hours: 1 }, internal.wallets.expireWithdrawals, {});

// Stock Finance caps double for financiers who earned it; old unsold stock freezes them.
crons.interval("stock finance caps", { hours: 24 }, internal.financedStock.reviewCaps, {});

export default crons;
