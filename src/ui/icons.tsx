export const emblem =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5zM12 1v3m0 16v3M1 12h3m16 0h3"/></svg>'
const paths = {
  history:
    'M6 4h12a3 3 0 0 1 3 3v2h-4M6 4a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h12M6 20a3 3 0 0 0 3-3v-1h12v1a3 3 0 0 1-6 0M17 16V7a3 3 0 0 1 3-3M7 9h6M7 12h4',
  characters: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a7 5 0 0 1 7-5h2a7 5 0 0 1 7 5v2Z',
  groups: 'M3 21V5m0 1c7-6 11 4 18-1l-3 5 3 5c-7 5-11-5-18 1M1 21h5',
  all: 'M3 4q5-2 9 1 4-3 9-1v15q-5-2-9 1-4-3-9-1zM12 5v15',
  magic: 'M10 3c0 6 2 8 8 8-6 0-8 2-8 9 0-7-2-9-8-9 6 0 8-2 8-8Zm9-2v5m-2.5-2.5h5M19 16v6m-3-3h6',
  folder: 'M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z',
  newFolder: 'M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM9 13.5h6M12 10.5v6',
  add: 'M5 12h14M12 5v14',
  back: 'm10 5-7 7 7 7M3 12h18',
  right: 'm9 5 7 7-7 7',
  tune: 'M3 6h3m4 0h11M3 12h11m4 0h3M3 18h4m4 0h10M10 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM18 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM11 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  close: 'm6 6 12 12M6 18 18 6',
  pin: 'm15 3 6 6-2 1-5 5-1 5-9-9 5-1 5-5zM8 16l-6 6',
  edit: 'm4 15 11-11q2-2 4 0l1 1q2 2 0 4L9 20l-6 1zM14 5l5 5',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  skip: 'M5 3h14M5 21h14M7 3v4q0 3 5 5 5-2 5-5V3M7 21v-4q0-3 5-5 5 2 5 5v4M9 18h6',
  opening: 'M2 17h20M6 17a6 6 0 0 1 12 0M12 3v4M3 9l2 2m16-2-2 2M5 21h14',
  scene: 'M4 20 16 8M7 17l1-7 7-7h6v6l-7 7zM14 12h5',
  capture: 'M5 4h14a1 1 0 0 1 1 1v16l-8-4-8 4V5a1 1 0 0 1 1-1Zm4 5h6M9 12h4',
  check: 'm4 12 5 5L20 6',
  refresh: 'M20 11a8 8 0 1 0-2 7M20 4v7h-7',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  upload: 'M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5',
  chat: 'M20 12a8 8 0 0 1-12 7l-5 2 1-5a8.5 8.5 0 1 1 16-4Z',
  eye: 'M2 12q10-16 20 0-10 16-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  compass: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-4-5-3 7-7 3 3-7zM12 0v4m0 16v4M0 12h4m16 0h4',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41',
  moon: 'M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z',
  auto: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 0v18a9 9 0 0 0 0-18Z',
  context: 'm12 3 9 4.5-9 4.5-9-4.5L12 3ZM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5',
  timeline: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3.5 2',
  copy: 'M8 8h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1ZM5 16H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v1',
  dice: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm3.5 5.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01',
  book: 'M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2V5Zm0 13a2 2 0 0 1 2-2h13M9 7h6',
  bulk: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11',
  link: 'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.5 1.5M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 1 0 5.66 5.66l1.5-1.5',
}
export type IconName = keyof typeof paths
export function Icon({
  name,
  size = 18,
  filled = false,
}: {
  name: IconName
  size?: number
  filled?: boolean
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
