export interface RumbleVideoIdentity {
  url: string;
  urlSlug: string | null;
  externalId: string | null;
  internalRumbleId: string | null;
  externalIdSource: "player-id" | "page-embed" | "page-data" | "none";
  title: string | null;
}

const RUMBLE_URL_PATTERN = /^https?:\/\/(www\.)?rumble\.com\//i;
const EMBED_ID_PATTERN = /https?:\/\/[^\s"']*rumble\.com\/embed\/(v[A-Za-z0-9]+)/i;
const PLAYER_ID_PATTERN = /^vid_([A-Za-z0-9]+)$/;

export function isRumbleUrl(url: string | null | undefined): boolean {
  return Boolean(url && RUMBLE_URL_PATTERN.test(url));
}

export function extractUrlSlug(url: string): string | null {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split("/").filter(Boolean);

    const watchSegment = segments.find((segment) =>
      /^v[A-Za-z0-9]+(?:-[^/]+)?\.html?$/i.test(segment)
    );

    if (watchSegment) {
      return watchSegment.replace(/\.html?$/i, "").split("-")[0] ?? null;
    }

    return null;
  } catch {
    return null;
  }
}

export function extractIdentityIds(): {
  externalId: string | null;
  internalRumbleId: string | null;
  source: RumbleVideoIdentity["externalIdSource"];
} {
  const player = document.querySelector<HTMLElement>("[id^='vid_']");
  const playerMatch = player?.id?.match(PLAYER_ID_PATTERN);
  const playerId = playerMatch?.[1] ?? null;

  if (
    playerId &&
    playerId !== "undefined" &&
    /^v[A-Za-z0-9]+$/.test(playerId)
  ) {
    return {
      externalId: playerId,
      internalRumbleId: null,
      source: "player-id"
    };
  }

  if (playerId && /^\d+$/.test(playerId)) {
    return {
      externalId: null,
      internalRumbleId: playerId,
      source: "player-id"
    };
  }

  const pageHtml = document.documentElement.outerHTML;
  const embedMatch = pageHtml.match(EMBED_ID_PATTERN);

  if (embedMatch?.[1]) {
    return {
      externalId: embedMatch[1],
      internalRumbleId: null,
      source: "page-embed"
    };
  }

  const numericId =
    document.querySelector<HTMLElement>("[data-video-id]")?.getAttribute("data-video-id") ??
    null;

  if (numericId && /^\d+$/.test(numericId)) {
    return {
      externalId: null,
      internalRumbleId: numericId,
      source: "page-data"
    };
  }

  return {
    externalId: null,
    internalRumbleId: null,
    source: "none"
  };
}

export function extractPageIdentity(): Partial<RumbleVideoIdentity> {
  const canonical =
    document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? null;

  const ogUrl =
    document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content ?? null;

  const title =
    document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content ??
    document.title ??
    null;

  const bestUrl = canonical ?? ogUrl ?? location.href;
  const ids = extractIdentityIds();

  return {
    url: bestUrl,
    urlSlug: extractUrlSlug(bestUrl),
    externalId: ids.externalId,
    internalRumbleId: ids.internalRumbleId,
    externalIdSource: ids.source,
    title: title || null
  };
}

export function normalizeExternalId(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
