import { Card, CardContent } from "@/components/ui/card";
export default function MarksLoading() {
  return <div aria-busy="true" className="space-y-5"><div className="h-6 w-40 animate-pulse rounded bg-[#1c324f]" /><div className="grid gap-3 sm:grid-cols-3">{[0,1,2].map((item)=><Card key={item}><CardContent className="h-20 animate-pulse p-4"><div className="h-full rounded bg-[#142944]" /></CardContent></Card>)}</div><Card><CardContent className="h-24 animate-pulse p-4"><div className="h-full rounded bg-[#142944]" /></CardContent></Card></div>;
}
