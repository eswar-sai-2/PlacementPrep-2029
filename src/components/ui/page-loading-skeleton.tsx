import { Card, CardContent, CardHeader } from "@/components/ui/card";

type PageLoadingVariant = "dashboard" | "planner" | "roadmap";

export function PageLoadingSkeleton({ variant }: { variant: PageLoadingVariant }) {
  const headingWidth = variant === "roadmap" ? "w-44" : variant === "planner" ? "w-40" : "w-52";

  return (
    <div aria-busy="true" role="status" aria-label={`Loading ${variant}`} className="space-y-5">
      <div className="space-y-2">
        <div className={`h-7 ${headingWidth} animate-pulse rounded bg-[#142944]`} />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-[#142944]" />
      </div>
      {variant === "dashboard" ? (
        <>
          <Card><CardContent className="h-36 animate-pulse p-5"><div className="h-full rounded bg-[#142944]" /></CardContent></Card>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <Card key={index}><CardContent className="space-y-3 p-5"><div className="h-3 w-24 animate-pulse rounded bg-[#1c324f]" /><div className="h-7 w-20 animate-pulse rounded bg-[#142944]" /><div className="h-3 w-32 animate-pulse rounded bg-[#142944]" /></CardContent></Card>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {Array.from({ length: 4 }, (_, index) => (
              <Card key={index}><CardHeader><div className="h-4 w-36 animate-pulse rounded bg-[#1c324f]" /></CardHeader><CardContent><div className="h-36 animate-pulse rounded bg-[#142944]" /></CardContent></Card>
            ))}
          </div>
        </>
      ) : variant === "planner" ? (
        <>
          <Card><CardContent className="h-14 animate-pulse p-4"><div className="h-full rounded bg-[#142944]" /></CardContent></Card>
          <div className="grid gap-3 sm:grid-cols-2">
            {Array.from({ length: 4 }, (_, index) => (
              <Card key={index}><CardContent className="space-y-3 p-4"><div className="h-4 w-36 animate-pulse rounded bg-[#1c324f]" /><div className="h-16 animate-pulse rounded bg-[#142944]" /></CardContent></Card>
            ))}
          </div>
          <Card><CardHeader><div className="h-4 w-40 animate-pulse rounded bg-[#1c324f]" /></CardHeader><CardContent className="space-y-2">{Array.from({ length: 5 }, (_, index) => <div key={index} className="h-12 animate-pulse rounded bg-[#142944]" />)}</CardContent></Card>
        </>
      ) : (
        <div className="space-y-3">
          {Array.from({ length: 6 }, (_, index) => (
            <Card key={index}><CardContent className="flex items-center gap-3 p-4"><div className="h-4 w-4 animate-pulse rounded bg-[#1c324f]" /><div className="min-w-0 flex-1 space-y-2"><div className="h-4 w-2/3 animate-pulse rounded bg-[#142944]" /><div className="h-3 w-1/3 animate-pulse rounded bg-[#142944]" /></div><div className="h-8 w-20 animate-pulse rounded bg-[#142944]" /></CardContent></Card>
          ))}
        </div>
      )}
      <span className="sr-only">Loading page content...</span>
    </div>
  );
}
