import type { Metadata } from "next";
import Workspace from "@/components/workspace/Workspace";

export const metadata: Metadata = {
  title: "Celestial 2.0 | Development workspace",
  robots: { index: false, follow: false },
};

export default function WorkspacePage() {
  return <Workspace />;
}
