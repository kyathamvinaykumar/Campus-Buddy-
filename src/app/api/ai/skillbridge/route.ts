import { field, structuredRoute } from "@/lib/ai/route-utils";

export const maxDuration = 60;

const str = { type: "string" };
const week = {
  type: "object",
  properties: { title: str, activity: str, deliverable: str },
  required: ["title", "activity", "deliverable"],
  additionalProperties: false,
};

export async function POST(request: Request) {
  return structuredRoute(request, {
    system: `You are a learning coach. Create exactly four weekly learning stages for the student's target career. Prioritize skills with the lowest self-rated levels. Each week needs a short title, a concrete achievable learning activity, and a measurable deliverable. Include practice and a final project or review. Levels range from 0 (not yet) to 3 (confident). Do not claim the student has completed any activity. Return the requested JSON only.`,
    schema: {
      type: "object",
      properties: { weeks: { type: "array", items: week } },
      required: ["weeks"],
      additionalProperties: false,
    },
    effort: "low",
    maxTokens: 2500,
    build: (body) => {
      const career = field(body, "career", 80);
      const skills = Array.isArray(body.skills) ? body.skills.slice(0, 12) : [];
      if (!career || !skills.length) return { error: "Choose a career and rate your skills first." };
      const ratings = skills.flatMap((s: unknown) => {
        if (!s || typeof s !== "object") return [];
        const item = s as Record<string, unknown>;
        const name = field(item, "name", 80);
        const level = item.level;
        return name && typeof level === "number" && Number.isInteger(level) && level >= 0 && level <= 3
          ? [`${name}: ${level}/3`] : [];
      });
      if (!ratings.length) return { error: "Provide valid skill ratings." };
      return `Target career: ${career}\nSelf-rated skills:\n${ratings.join("\n")}`;
    },
    maxDocs: 0,
  });
}
