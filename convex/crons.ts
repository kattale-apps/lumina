import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Issued quotations lapse at the end of their validity, which frees their stock holds.
crons.interval("expire quotations", { hours: 1 }, internal.quotations.expireDue, {});

// Sign-ups whose email or SMS code was never typed free up the email or number again.
crons.interval("delete abandoned sign-ups", { minutes: 15 }, internal.verification.deleteAbandonedSignUps, {});

export default crons;
