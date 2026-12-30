import { Brain } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

export default function AIAssessmentLoading() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="space-y-2">
        <div className="h-7 w-48 animate-pulse rounded bg-[#142944]" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded bg-[#142944]" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((item) => (
          <Card key={item}>
            <CardContent className="flex items-center gap-3 p-4">
              <Brain className="h-5 w-5 text-teal-300" />
              <div className="space-y-2"><div className="h-3 w-24 animate-pulse rounded bg-[#142944]" /><div className="h-5 w-16 animate-pulse rounded bg-[#142944]" /></div>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        {[1, 2, 3].map((item) => (
          <Card key={item}>
            <CardHeader><div className="h-4 w-36 animate-pulse rounded bg-[#142944]" /></CardHeader>
            <CardContent><div className="h-24 animate-pulse rounded bg-[#142944]" /></CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
