import { Card, CardContent, CardHeader } from "@/components/ui/card";

export default function VideosLoading() {
  return (
    <div aria-busy="true" className="space-y-5">
      <div className="space-y-2">
        <div className="h-6 w-40 animate-pulse rounded bg-[#1c324f]" />
        <div className="h-4 w-72 max-w-full animate-pulse rounded bg-[#142944]" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <Card key={item}><CardContent className="space-y-3 p-4"><div className="h-3 w-24 animate-pulse rounded bg-[#1c324f]" /><div className="h-6 w-16 animate-pulse rounded bg-[#142944]" /></CardContent></Card>
        ))}
      </div>
      <Card><CardHeader><div className="h-10 animate-pulse rounded bg-[#142944]" /></CardHeader></Card>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <Card key={item}><CardContent className="space-y-3 p-4"><div className="aspect-video animate-pulse rounded-lg bg-[#142944]" /><div className="h-4 w-48 animate-pulse rounded bg-[#1c324f]" /><div className="h-3 w-full animate-pulse rounded bg-[#142944]" /></CardContent></Card>
        ))}
      </div>
    </div>
  );
}
