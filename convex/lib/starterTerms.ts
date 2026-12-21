import type { PaymentCategory } from "./paymentConnectors";

/**
 * The starting terms of a new payment option, by category (the super admin edits them before
 * switching it on). Shared by the Payments page and the operator tools in convex/payments.ts.
 */

const REFUNDS = "Refunds take 3 to 5 working days to clear, and the refund fee shown at checkout is deducted.";

/** An application's plan, from proposal to the wallet (instalments, pay as you use). */
const PLAN_BODY = `1. With your application you propose a payment plan: a deposit, how many payments, weekly or monthly, and the date of the first payment. The provider decides on your application and may offer you a different plan.\n2. Solar Switch shares your application and answers only with this provider.\n3. If it is approved, your payment plan appears in your wallet in the app: what you ordered, every payment and its due date. You pay each payment there, by mobile money or card on Pesapal's payment page; Pesapal adds its own service fee there.\n4. The standard terms for payment plans also apply: the plan charge, reminders, missed payments and cancelling.\n5. Your order is delivered as agreed in your approved plan.\n6. If your application is not approved, you can choose another way to pay.`;

export const APPLICATION_TERMS =
  "Application fee: this option is an application to the provider named above, who decides whether to approve it. At checkout you pay only the application fee shown (a % of your order total and/or a fixed amount), by mobile money or card on Pesapal's payment page; Pesapal adds its own service fee there. Once it is paid, Solar Switch sends your order details and answers to the provider for approval. The application fee is non-refundable, including when the application is not approved or is withdrawn.";

/** Starting terms for a new option, to edit before switching it on. */
export function starterTerms(category: PaymentCategory, application = false) {
  // Save up for it with an outside financier (e.g. a SACCO): the financier saves on its own terms.
  const base = application && category === "wallet" ? FINANCIER_SAVING_TERMS : starterTermsBody(category);
  return application ? `${APPLICATION_TERMS}\n\n${base}` : base;
}

function starterTermsBody(category: PaymentCategory) {
  switch (category) {
    case "full":
      return `1. You pay the full price of your order, plus any fee shown, before it is delivered, in one payment by mobile money or card on the payment provider's page (for example Pesapal).\n2. The payment provider may add its own service fee on its page. It is not part of this bill and does not go to Solar Switch; checkout shows what it will most likely be.\n3. Your order is confirmed once the payment provider confirms your payment.\n4. ${REFUNDS}`;
    case "instalments":
      return PLAN_BODY;
    case "payg":
      return `Pay as you use: the provider named above pays for your order and you repay it over time.\n\n${PLAN_BODY}`;
    case "wallet":
      // Save in app (the Solar Switch App wallet).
      return `1. Save in app: you save toward the items you chose in your Solar Switch App wallet, in amounts you choose, whenever you like, by mobile money or card on Pesapal's payment page. There is no application fee. Pesapal adds its own service fee on its page.\n2. Prices can change with exchange rates and availability. Your goal always follows the items' current shop price; nothing is reserved and no price is held while you save.\n3. When your savings cover the current price, you can buy the items with your savings. Anything left over stays in your wallet.\n4. You can withdraw some or all of your savings at any time, free of charge, to your mobile money number. Withdrawals are usually paid within 3 working days.\n5. You can stop saving at any time. Nothing else changes: your savings stay yours to withdraw.`;
    case "kattale":
      return `1. Checkout with Kattale is part of our social enterprise. With your order you make a contribution to the Solar Switch App Academy, to help it keep growing and teach more people about solar.\n2. You choose the amount of your contribution. It is added to your bill, and the whole contribution goes to the Academy.\n3. Your contribution is non-refundable, including when an order is cancelled or refunded.\n4. You pay the whole bill (your order, any fee shown, and your contribution) in one payment on Pesapal's payment page, by mobile money or card. Your order is confirmed once Pesapal confirms your payment.\n5. Pesapal adds its own service fee on its payment page. It is not part of this bill and does not go to Solar Switch or the Academy; checkout shows what it will most likely be.\n6. ${REFUNDS} The refund never includes your Academy contribution.`;
  }
}

const FINANCIER_SAVING_TERMS = `1. This is an application to save with the provider named above (for example a SACCO), on the provider's own terms.\n2. Solar Switch shares your application and answers only with this provider.\n3. If approved, your savings plan appears in your wallet and your savings go into your Solar Switch App wallet.\n4. If declined, you can choose another way to pay, including Save in app.`;
