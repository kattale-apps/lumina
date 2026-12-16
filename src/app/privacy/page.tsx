import type { Metadata } from "next";
import { PrivacyNotice } from "./PrivacyNotice";

export const metadata: Metadata = {
  title: "Privacy notice",
  description:
    "How Solar Switch collects, uses, protects and keeps personal data, your rights under Uganda's Data Protection and Privacy Act, 2019, and how to contact our Data Protection Officer."
};

export default function PrivacyPage() {
  return <PrivacyNotice />;
}
