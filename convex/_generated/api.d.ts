/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as academy from "../academy.js";
import type * as access from "../access.js";
import type * as activityLog from "../activityLog.js";
import type * as admin from "../admin.js";
import type * as appliances from "../appliances.js";
import type * as applications from "../applications.js";
import type * as assessments from "../assessments.js";
import type * as auth from "../auth.js";
import type * as brandCatalogue from "../brandCatalogue.js";
import type * as brandLogos from "../brandLogos.js";
import type * as brandUpload from "../brandUpload.js";
import type * as budget from "../budget.js";
import type * as catalogue from "../catalogue.js";
import type * as catalogueImport from "../catalogueImport.js";
import type * as checks from "../checks.js";
import type * as contacts from "../contacts.js";
import type * as crons from "../crons.js";
import type * as customers from "../customers.js";
import type * as estimator from "../estimator.js";
import type * as files from "../files.js";
import type * as generalWallet from "../generalWallet.js";
import type * as http from "../http.js";
import type * as i18n from "../i18n.js";
import type * as inbox from "../inbox.js";
import type * as itemRequests from "../itemRequests.js";
import type * as leads from "../leads.js";
import type * as lib_academy from "../lib/academy.js";
import type * as lib_academyContent from "../lib/academyContent.js";
import type * as lib_academyI18n_ach from "../lib/academyI18n/ach.js";
import type * as lib_academyI18n_index from "../lib/academyI18n/index.js";
import type * as lib_academyI18n_lg from "../lib/academyI18n/lg.js";
import type * as lib_academyI18n_nyn from "../lib/academyI18n/nyn.js";
import type * as lib_academyI18n_sw from "../lib/academyI18n/sw.js";
import type * as lib_academyI18n_teo from "../lib/academyI18n/teo.js";
import type * as lib_academyI18n_xog from "../lib/academyI18n/xog.js";
import type * as lib_accountSetup from "../lib/accountSetup.js";
import type * as lib_activityCategories from "../lib/activityCategories.js";
import type * as lib_applianceDefaults from "../lib/applianceDefaults.js";
import type * as lib_applianceGuide from "../lib/applianceGuide.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_batteryRatings from "../lib/batteryRatings.js";
import type * as lib_brandAccess from "../lib/brandAccess.js";
import type * as lib_brands from "../lib/brands.js";
import type * as lib_budget from "../lib/budget.js";
import type * as lib_catalogueDefaults from "../lib/catalogueDefaults.js";
import type * as lib_contacts from "../lib/contacts.js";
import type * as lib_crm from "../lib/crm.js";
import type * as lib_estimate from "../lib/estimate.js";
import type * as lib_files from "../lib/files.js";
import type * as lib_finance from "../lib/finance.js";
import type * as lib_identifier from "../lib/identifier.js";
import type * as lib_imageSize from "../lib/imageSize.js";
import type * as lib_itemTypes from "../lib/itemTypes.js";
import type * as lib_kattale from "../lib/kattale.js";
import type * as lib_languages from "../lib/languages.js";
import type * as lib_load from "../lib/load.js";
import type * as lib_momoLimit from "../lib/momoLimit.js";
import type * as lib_money from "../lib/money.js";
import type * as lib_orderPayment from "../lib/orderPayment.js";
import type * as lib_otp from "../lib/otp.js";
import type * as lib_paymentConnectors from "../lib/paymentConnectors.js";
import type * as lib_pdfTrace from "../lib/pdfTrace.js";
import type * as lib_pesapal from "../lib/pesapal.js";
import type * as lib_photoOrder from "../lib/photoOrder.js";
import type * as lib_planSchedule from "../lib/planSchedule.js";
import type * as lib_planTerms from "../lib/planTerms.js";
import type * as lib_priceHistory from "../lib/priceHistory.js";
import type * as lib_priceLists_deye from "../lib/priceLists/deye.js";
import type * as lib_priceLists_dyness from "../lib/priceLists/dyness.js";
import type * as lib_priceLists_genixgreen from "../lib/priceLists/genixgreen.js";
import type * as lib_priceLists_goodwe from "../lib/priceLists/goodwe.js";
import type * as lib_priceLists_huapu from "../lib/priceLists/huapu.js";
import type * as lib_priceLists_lcstar from "../lib/priceLists/lcstar.js";
import type * as lib_priceLists_luxwatt from "../lib/priceLists/luxwatt.js";
import type * as lib_priceLists_sako from "../lib/priceLists/sako.js";
import type * as lib_priceLists_srne from "../lib/priceLists/srne.js";
import type * as lib_priceLists_sumry from "../lib/priceLists/sumry.js";
import type * as lib_priceLists_ttnergy from "../lib/priceLists/ttnergy.js";
import type * as lib_pricing from "../lib/pricing.js";
import type * as lib_priority from "../lib/priority.js";
import type * as lib_productLines from "../lib/productLines.js";
import type * as lib_quote from "../lib/quote.js";
import type * as lib_quotePdf from "../lib/quotePdf.js";
import type * as lib_referral from "../lib/referral.js";
import type * as lib_requester from "../lib/requester.js";
import type * as lib_savings from "../lib/savings.js";
import type * as lib_search from "../lib/search.js";
import type * as lib_shopParts from "../lib/shopParts.js";
import type * as lib_signup from "../lib/signup.js";
import type * as lib_sizing from "../lib/sizing.js";
import type * as lib_sourcing from "../lib/sourcing.js";
import type * as lib_specEstimate from "../lib/specEstimate.js";
import type * as lib_specExtract from "../lib/specExtract.js";
import type * as lib_specFields from "../lib/specFields.js";
import type * as lib_specValues from "../lib/specValues.js";
import type * as lib_starterTerms from "../lib/starterTerms.js";
import type * as lib_stock from "../lib/stock.js";
import type * as lib_tariff from "../lib/tariff.js";
import type * as lib_twoStep from "../lib/twoStep.js";
import type * as lib_upgrade from "../lib/upgrade.js";
import type * as lib_validation from "../lib/validation.js";
import type * as lib_whatsapp from "../lib/whatsapp.js";
import type * as lib_whatsappRoute from "../lib/whatsappRoute.js";
import type * as margins from "../margins.js";
import type * as operations from "../operations.js";
import type * as payments from "../payments.js";
import type * as pdfLinks from "../pdfLinks.js";
import type * as pesapalCheckout from "../pesapalCheckout.js";
import type * as priceLists from "../priceLists.js";
import type * as products from "../products.js";
import type * as profile from "../profile.js";
import type * as quotations from "../quotations.js";
import type * as referrals from "../referrals.js";
import type * as requestPhotos from "../requestPhotos.js";
import type * as responses from "../responses.js";
import type * as salesDocuments from "../salesDocuments.js";
import type * as salesLog from "../salesLog.js";
import type * as savings from "../savings.js";
import type * as securityReview from "../securityReview.js";
import type * as settings from "../settings.js";
import type * as shop from "../shop.js";
import type * as shopBrands from "../shopBrands.js";
import type * as sizing from "../sizing.js";
import type * as smsReports from "../smsReports.js";
import type * as sourcing from "../sourcing.js";
import type * as staff from "../staff.js";
import type * as stock from "../stock.js";
import type * as suppliers from "../suppliers.js";
import type * as support from "../support.js";
import type * as sync from "../sync.js";
import type * as twoStep from "../twoStep.js";
import type * as upgrades from "../upgrades.js";
import type * as users from "../users.js";
import type * as verification from "../verification.js";
import type * as visits from "../visits.js";
import type * as wallet from "../wallet.js";
import type * as whatsappAgents from "../whatsappAgents.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  academy: typeof academy;
  access: typeof access;
  activityLog: typeof activityLog;
  admin: typeof admin;
  appliances: typeof appliances;
  applications: typeof applications;
  assessments: typeof assessments;
  auth: typeof auth;
  brandCatalogue: typeof brandCatalogue;
  brandLogos: typeof brandLogos;
  brandUpload: typeof brandUpload;
  budget: typeof budget;
  catalogue: typeof catalogue;
  catalogueImport: typeof catalogueImport;
  checks: typeof checks;
  contacts: typeof contacts;
  crons: typeof crons;
  customers: typeof customers;
  estimator: typeof estimator;
  files: typeof files;
  generalWallet: typeof generalWallet;
  http: typeof http;
  i18n: typeof i18n;
  inbox: typeof inbox;
  itemRequests: typeof itemRequests;
  leads: typeof leads;
  "lib/academy": typeof lib_academy;
  "lib/academyContent": typeof lib_academyContent;
  "lib/academyI18n/ach": typeof lib_academyI18n_ach;
  "lib/academyI18n/index": typeof lib_academyI18n_index;
  "lib/academyI18n/lg": typeof lib_academyI18n_lg;
  "lib/academyI18n/nyn": typeof lib_academyI18n_nyn;
  "lib/academyI18n/sw": typeof lib_academyI18n_sw;
  "lib/academyI18n/teo": typeof lib_academyI18n_teo;
  "lib/academyI18n/xog": typeof lib_academyI18n_xog;
  "lib/accountSetup": typeof lib_accountSetup;
  "lib/activityCategories": typeof lib_activityCategories;
  "lib/applianceDefaults": typeof lib_applianceDefaults;
  "lib/applianceGuide": typeof lib_applianceGuide;
  "lib/audit": typeof lib_audit;
  "lib/auth": typeof lib_auth;
  "lib/batteryRatings": typeof lib_batteryRatings;
  "lib/brandAccess": typeof lib_brandAccess;
  "lib/brands": typeof lib_brands;
  "lib/budget": typeof lib_budget;
  "lib/catalogueDefaults": typeof lib_catalogueDefaults;
  "lib/contacts": typeof lib_contacts;
  "lib/crm": typeof lib_crm;
  "lib/estimate": typeof lib_estimate;
  "lib/files": typeof lib_files;
  "lib/finance": typeof lib_finance;
  "lib/identifier": typeof lib_identifier;
  "lib/imageSize": typeof lib_imageSize;
  "lib/itemTypes": typeof lib_itemTypes;
  "lib/kattale": typeof lib_kattale;
  "lib/languages": typeof lib_languages;
  "lib/load": typeof lib_load;
  "lib/momoLimit": typeof lib_momoLimit;
  "lib/money": typeof lib_money;
  "lib/orderPayment": typeof lib_orderPayment;
  "lib/otp": typeof lib_otp;
  "lib/paymentConnectors": typeof lib_paymentConnectors;
  "lib/pdfTrace": typeof lib_pdfTrace;
  "lib/pesapal": typeof lib_pesapal;
  "lib/photoOrder": typeof lib_photoOrder;
  "lib/planSchedule": typeof lib_planSchedule;
  "lib/planTerms": typeof lib_planTerms;
  "lib/priceHistory": typeof lib_priceHistory;
  "lib/priceLists/deye": typeof lib_priceLists_deye;
  "lib/priceLists/dyness": typeof lib_priceLists_dyness;
  "lib/priceLists/genixgreen": typeof lib_priceLists_genixgreen;
  "lib/priceLists/goodwe": typeof lib_priceLists_goodwe;
  "lib/priceLists/huapu": typeof lib_priceLists_huapu;
  "lib/priceLists/lcstar": typeof lib_priceLists_lcstar;
  "lib/priceLists/luxwatt": typeof lib_priceLists_luxwatt;
  "lib/priceLists/sako": typeof lib_priceLists_sako;
  "lib/priceLists/srne": typeof lib_priceLists_srne;
  "lib/priceLists/sumry": typeof lib_priceLists_sumry;
  "lib/priceLists/ttnergy": typeof lib_priceLists_ttnergy;
  "lib/pricing": typeof lib_pricing;
  "lib/priority": typeof lib_priority;
  "lib/productLines": typeof lib_productLines;
  "lib/quote": typeof lib_quote;
  "lib/quotePdf": typeof lib_quotePdf;
  "lib/referral": typeof lib_referral;
  "lib/requester": typeof lib_requester;
  "lib/savings": typeof lib_savings;
  "lib/search": typeof lib_search;
  "lib/shopParts": typeof lib_shopParts;
  "lib/signup": typeof lib_signup;
  "lib/sizing": typeof lib_sizing;
  "lib/sourcing": typeof lib_sourcing;
  "lib/specEstimate": typeof lib_specEstimate;
  "lib/specExtract": typeof lib_specExtract;
  "lib/specFields": typeof lib_specFields;
  "lib/specValues": typeof lib_specValues;
  "lib/starterTerms": typeof lib_starterTerms;
  "lib/stock": typeof lib_stock;
  "lib/tariff": typeof lib_tariff;
  "lib/twoStep": typeof lib_twoStep;
  "lib/upgrade": typeof lib_upgrade;
  "lib/validation": typeof lib_validation;
  "lib/whatsapp": typeof lib_whatsapp;
  "lib/whatsappRoute": typeof lib_whatsappRoute;
  margins: typeof margins;
  operations: typeof operations;
  payments: typeof payments;
  pdfLinks: typeof pdfLinks;
  pesapalCheckout: typeof pesapalCheckout;
  priceLists: typeof priceLists;
  products: typeof products;
  profile: typeof profile;
  quotations: typeof quotations;
  referrals: typeof referrals;
  requestPhotos: typeof requestPhotos;
  responses: typeof responses;
  salesDocuments: typeof salesDocuments;
  salesLog: typeof salesLog;
  savings: typeof savings;
  securityReview: typeof securityReview;
  settings: typeof settings;
  shop: typeof shop;
  shopBrands: typeof shopBrands;
  sizing: typeof sizing;
  smsReports: typeof smsReports;
  sourcing: typeof sourcing;
  staff: typeof staff;
  stock: typeof stock;
  suppliers: typeof suppliers;
  support: typeof support;
  sync: typeof sync;
  twoStep: typeof twoStep;
  upgrades: typeof upgrades;
  users: typeof users;
  verification: typeof verification;
  visits: typeof visits;
  wallet: typeof wallet;
  whatsappAgents: typeof whatsappAgents;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
