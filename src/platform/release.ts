import installers from './desktop-files.json' with { type: 'json' };

export interface Build {
  version: string;
  revision?: string;
  highlights: string[];
  upcoming: string[];
}

declare global {
  interface Window {
    __TAILFIN_DESKTOP__?: {
      version: string;
      platform: keyof typeof installers;
    };
  }
}

export function releaseHighlights(markdown: string, heading: string) {
  const notes = markdown.replace(/<!-- commits:start -->[\s\S]*?<!-- commits:end -->/g, '');
  const section = notes
    .split(/^##[ \t]+/m)
    .find((part) => part.split('\n', 1)[0]?.trim() === heading);
  const highlights = section?.split(/^### /m).find((part) => /^Highlights[ \t]*\r?\n/.test(part));
  return (highlights ?? '')
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2).trim());
}

export function currentRelease(build: Build) {
  const desktop = window.__TAILFIN_DESKTOP__;
  const installer =
    desktop?.version === build.version && Object.hasOwn(installers, desktop.platform)
      ? installers[desktop.platform]
      : undefined;
  const upcoming = (!installer || !build.highlights.length) && build.upcoming.length > 0;
  return {
    installer,
    version: 'v' + build.version + (installer ? '' : '-dev'),
    revision: !installer && build.revision ? ' · ' + build.revision : '',
    upcoming,
    highlights: upcoming ? build.upcoming : build.highlights,
  };
}

export async function checkForUpdates(signal: AbortSignal) {
  const response = await fetch('/_tailfin/updates', {
    signal,
    cache: 'no-store',
    redirect: 'error',
  });
  if (response.status !== 200) throw new Error('Update service unavailable');
  const result: unknown = await response.json();
  if (
    result &&
    typeof result === 'object' &&
    'status' in result &&
    (result.status === 'current' || result.status === 'available') &&
    'version' in result &&
    typeof result.version === 'string' &&
    /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(result.version) &&
    result.version.split('.').every((part) => Number.isSafeInteger(Number(part)))
  ) {
    return result.status === 'available' ? result.version : null;
  }
  throw new Error('Invalid update response');
}
