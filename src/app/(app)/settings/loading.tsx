import { Card, CardContent, CardHeader } from "@/components/ui/card";

export default function SettingsLoading() {
  return (
    <div aria-busy="true" className="space-y-5">
      <div className="space-y-2">
        <div className="h-6 w-44 animate-pulse rounded bg-[#1c324f]" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-[#142944]" />
      </div>
      {Array.from({ length: 4 }, (_, index) => (
        <Card key={index}>
          <CardHeader><div className="h-4 w-44 animate-pulse rounded bg-[#1c324f]" /></CardHeader>
          <CardContent><div className="h-28 animate-pulse rounded bg-[#142944]" /></CardContent>
        </Card>
      ))}
    </div>
  );
}
