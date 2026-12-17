import { buildLlmsFullTxt } from "@/lib/ai/llms";

export function GET(request: Request) {
  const origin = new URL(request.url).origin;

  return new Response(buildLlmsFullTxt(origin), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
