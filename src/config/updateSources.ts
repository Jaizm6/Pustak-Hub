export interface UpdateSourceConfig {
  id: string;
  name: string;
  repo: string;
  tag: string;
  self?: boolean;
  /** Unverified repos show "No release published yet" cleanly on 404 without surfacing errors. */
  unverified?: boolean;
}

export const UPDATE_SOURCES: readonly UpdateSourceConfig[] = [
  {
    id: 'pustak-hub',
    name: 'Pustak Hub',
    repo: 'Jaizm6/Pustak-Hub',
    tag: 'latest-apk',
    self: true,
    unverified: false,
  },
  {
    id: 'jivanlekh',
    name: 'JivanLekh',
    repo: 'Jaizm6/JivanLekh',
    tag: 'latest-apk',
    unverified: true,
  },
  {
    id: 'jivanos',
    name: 'JivanOS',
    repo: 'Jaizm6/JivanOS',
    tag: 'latest-apk',
    unverified: true,
  },
];

export const SELF_UPDATE_SOURCE = UPDATE_SOURCES.find((s) => s.self) ?? UPDATE_SOURCES[0];
export const SIBLING_UPDATE_SOURCES = UPDATE_SOURCES.filter((s) => !s.self);

export function getReleasesPageUrl(repo: string): string {
  return `https://github.com/${repo}/releases`;
}
