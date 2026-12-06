import { Email } from "@convex-dev/auth/providers/Email";
import { Password } from "@convex-dev/auth/providers/Password";
import { convexAuth } from "@convex-dev/auth/server";
import type { GenericActionCtx } from "convex/server";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { saveAccountProfile } from "./lib/accountSetup";
import { BAD_LOGIN_ID, normaliseLoginId } from "./lib/identifier";
import { OTP_MINUTES, PHONE_SIGN_UP_LATER, generateOtp, sendOtp, smsReady, type OtpPurpose } from "./lib/otp";

/**
 * A 6-digit code sent to the login itself: an email by email, a +256 number by SMS. Within the
 * send limit (convex/verification.ts) so nobody can flood a phone or use up SMS credit.
 */
function codeProvider(id: string, purpose: OtpPurpose) {
  return Email({
    id,
    maxAge: OTP_MINUTES * 60,
    generateVerificationToken: async () => generateOtp(),
    // Convex Auth passes its action context as a second argument.
    async sendVerificationRequest({ identifier, token }, ctx?: unknown) {
      // Counted per login however it was typed (0772… and +256772… are the same phone).
      const login = normaliseLoginId(identifier)?.value ?? identifier;
      await (ctx as GenericActionCtx<DataModel>).runMutation(internal.verification.allowCodeSend, { identifier: login });
      await sendOtp(identifier, token, { purpose });
    }
  });
}

/** Confirms a new account's email or Ugandan phone number. */
const SignUpCode = codeProvider("signup-code", "signup");
/** Lets someone who forgot their password choose a new one. */
const ResetCode = codeProvider("password-reset", "reset");

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Password<DataModel>({
      // The login is an email or a Ugandan mobile number. Convex Auth calls it "email" either way.
      profile(params) {
        const login = normaliseLoginId(String(params.email ?? ""));
        if (!login) throw new ConvexError(BAD_LOGIN_ID);
        if (params.flow === "signUp" && login.kind === "phone" && !smsReady()) throw new ConvexError(PHONE_SIGN_UP_LATER);
        const name = String(params.name ?? "").trim();
        return name ? { email: login.value, name } : { email: login.value };
      },
      verify: SignUpCode,
      reset: ResetCode
    })
  ],
  callbacks: {
    async afterUserCreatedOrUpdated(ctx: MutationCtx, args) {
      await saveAccountProfile(ctx, {
        userId: args.userId,
        existingUserId: args.existingUserId,
        type: args.type,
        profile: args.profile as Record<string, unknown>
      });
    }
  }
});
