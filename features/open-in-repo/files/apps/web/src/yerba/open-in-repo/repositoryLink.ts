import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import type { RepositoryIdentity } from "@t3tools/contracts/environment";
import { cloneUrlForProtocol } from "@t3tools/shared/cloneUrl";
import { parseGitRemoteRepository } from "@t3tools/shared/git";
import type { ComponentType } from "react";

import { getSourceControlPresentationForKind } from "~/sourceControlPresentation";

function cleanRepositoryUrl(url: URL): string | null {
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.username = "";
  url.password = "";
  url.search = "";
  url.hash = "";
  url.pathname = url.pathname.replace(/\/+$/u, "").replace(/\.git$/u, "");
  if (url.pathname === "/" || url.pathname === "") return null;
  return url.toString();
}

function webUrlOf(value: string | undefined): string | null {
  if (value === undefined) return null;
  try {
    return cleanRepositoryUrl(new URL(value));
  } catch {
    return null;
  }
}

function httpsUrlOfRemote(remoteUrl: string | undefined): string | null {
  if (remoteUrl === undefined) return null;
  // Rewriting drops any userinfo in an SSH remote; cleanRepositoryUrl strips it from HTTPS ones.
  const https = cloneUrlForProtocol(remoteUrl, "https");
  return https === null ? null : webUrlOf(https);
}

function httpsUrlOfCanonicalKey(canonicalKey: string | undefined): string | null {
  if (canonicalKey === undefined) return null;
  const segments = canonicalKey.split("/").filter((segment) => segment.length > 0);
  // A canonical key is `<host>/<owner>/<repository>…`; anything shorter names no repository page.
  if (segments.length < 3) return null;
  return webUrlOf(`https://${canonicalKey.replace(/\/+$/u, "")}`);
}

export interface RepositoryLink {
  readonly url: string;
  /** Localized label, such as "Open in GitHub". */
  readonly label: string;
  readonly Icon: ComponentType<{ readonly className?: string }>;
}

/** The project's repository page, when it has one. */
export function resolveRepositoryLink(input: {
  readonly identity: RepositoryIdentity | null | undefined;
  readonly label: (providerName: string) => string;
}): RepositoryLink | null {
  const { identity } = input;
  if (identity === null || identity === undefined) return null;
  const remoteUrl = identity.origin?.remoteUrl ?? identity.locator?.remoteUrl;
  const canonicalKey = identity.origin?.canonicalKey ?? identity.canonicalKey;
  const remoteUrlHost = remoteUrl === undefined ? null : parseGitRemoteRepository(remoteUrl)?.host;
  const canonicalHost = canonicalKey?.split("/")[0]?.toLowerCase();
  // The server resolves SSH host aliases into the canonical key, so a host mismatch favors it;
  // on the same host the remote as written keeps its casing and port.
  const remoteHttps = httpsUrlOfRemote(remoteUrl);
  const url =
    webUrlOf(identity.webUrl) ??
    (remoteHttps !== null &&
    (canonicalHost === undefined || remoteUrlHost === undefined || remoteUrlHost === canonicalHost)
      ? remoteHttps
      : (httpsUrlOfCanonicalKey(canonicalKey) ?? remoteHttps));
  if (url === null) return null;
  // The identity's provider describes its primary remote, which can differ from the origin opened.
  const recognized = sourceControlClients.recognizeRemote(url)?.kind;
  const kind =
    recognized !== undefined && recognized !== "unknown"
      ? recognized
      : (identity.provider ?? recognized);
  if (kind === undefined) return null;
  const presentation = getSourceControlPresentationForKind(kind);
  if (presentation.definition.kind !== kind) return null;
  return {
    url,
    label: input.label(presentation.providerName),
    Icon: presentation.Icon as ComponentType<{ readonly className?: string }>,
  };
}
