import type { Metadata } from "next";
import { AboutUs } from "./AboutUs";

export const metadata: Metadata = {
  title: "About us",
  description: "Solar Switch is under proprietary development by KATTALE GROUP and BAAKTECH UG, Kampala, Uganda."
};

export default function AboutPage() {
  return <AboutUs />;
}
