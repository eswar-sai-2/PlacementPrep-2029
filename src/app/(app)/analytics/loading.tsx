import { Card, CardContent, CardHeader } from "@/components/ui/card";

export default function AnalyticsLoading() {
  return (
    <div aria-busy="true" className="space-y-5">
      <div className="space-y-2">
        <div className="h-6 w-52 animate-pulse rounded bg-[#1c324f]" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-[#142944]" />
      </div>
      <Card><CardContent className="h-20 animate-pulse p-4"><div className="h-full rounded bg-[#142944]" /></CardContent></Card>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => <Card key={index}><CardContent className="h-24 animate-pulse p-4"><div className="h-full rounded bg-[#142944]" /></CardContent></Card>)}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {Array.from({ length: 4 }, (_, index) => <Card key={index}><CardHeader><div className="h-4 w-40 animate-pulse rounded bg-[#1c324f]" /></CardHeader><CardContent><div className="h-56 animate-pulse rounded bg-[#142944]" /></CardContent></Card>)}
      </div>
    </div>
  );
}
