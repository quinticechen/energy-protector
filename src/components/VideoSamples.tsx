import { useState } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import type { VideoSample } from "@shared/labels.ts";
import { IconButton } from "@/components/IconButton";
import { cn } from "@/lib/utils";

/** Thumbnails of watched or newest videos; clicking one plays it in place. */
export function VideoSamples({ samples }: { samples: VideoSample[] }) {
  const { t } = useTranslation();
  const [playing, setPlaying] = useState<string | null>(null);
  const current = samples.find((sample) => sample.videoId === playing);

  return (
    <div className="mt-2 space-y-2">
      <div className="grid max-w-2xl grid-cols-2 gap-2 sm:grid-cols-4">
        {samples.map(({ videoId, title }) => (
          <button
            key={videoId}
            type="button"
            className="space-y-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t("labels.play", { title })}
            aria-pressed={videoId === playing}
            title={title}
            onClick={() => setPlaying(videoId === playing ? null : videoId)}
          >
            <img
              src={`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`}
              alt=""
              loading="lazy"
              className={cn("aspect-video w-full rounded bg-muted object-cover", videoId === playing && "ring-2 ring-primary")}
            />
            <span className="line-clamp-2 text-xs text-muted-foreground">{title}</span>
          </button>
        ))}
      </div>
      {current && (
        <div className="flex max-w-2xl items-start gap-1">
          {/* The no-cookie player keeps these previews out of the admin's own recommendations. */}
          <iframe
            key={current.videoId}
            src={`https://www.youtube-nocookie.com/embed/${current.videoId}?autoplay=1`}
            title={current.title}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            className="aspect-video w-full rounded border-0"
          />
          <IconButton icon={X} label={t("labels.closePlayer")} onClick={() => setPlaying(null)} />
        </div>
      )}
    </div>
  );
}
