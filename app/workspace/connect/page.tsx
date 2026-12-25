import type { Metadata } from "next";
import StagingConnect from "@/components/workspace/StagingConnect";

export const metadata: Metadata = {
  title: "Celestial 2.0 | Staging connection",
  robots: { index: false, follow: false },
};

export default function StagingConnectPage() {
  return <StagingConnect />;
}
