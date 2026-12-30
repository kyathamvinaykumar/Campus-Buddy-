import type { Metadata } from "next";
import { LearnTool } from "@/components/tools/learn-tool";

export const metadata: Metadata = { title: "Learn Hub" };

export default async function Page({ searchParams }: PageProps<"/learn">) {
  const { c, skill } = await searchParams;
  return <LearnTool openId={typeof c === "string" ? c : undefined} initialSkill={typeof skill === "string" ? skill.slice(0, 200) : undefined} />;
}
