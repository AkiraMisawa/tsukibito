type Props = {
  name: string;
  isFolder?: boolean;
  /** Whether it stays where the user has it. An arrow says so */
  inPlace?: boolean;
};

/** Shows of what kind a file is. */
export function FilePicture({ name, isFolder = false, inPlace = false }: Props) {
  return (
    <svg className="file-picture" viewBox="0 0 48 54" aria-hidden="true">
      <path d={isFolder ? "M5 14a3 3 0 0 1 3-3h10l5 5h17a3 3 0 0 1 3 3v20a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z" : pictureOf(name)} />
      {inPlace && <path className="arrow" d="M27 53V41h12M27 41l14 12" />}
    </svg>
  );
}

function pictureOf(name: string): string {
  if (/\.md$/i.test(name)) return "M8 9h22M8 15h30M8 20h26M8 41h30M8 46h18M8 35l7-5 6 3 8-7 9 4";
  if (/\.([ct]sv|xlsx)$/i.test(name)) return "M6 10h36v34H6zM6 18h36M6 26h36M6 35h36M18 10v34M30 10v34";
  if (/\.html?$/i.test(name)) return "M5 10h38v34H5zM5 18h38M9 14h1M14 14h1M12 25h13v12H12zM30 25h8M30 31h8M30 37h5";
  if (/\.diagram$/i.test(name)) return "M5 9h17v12H5zM26 33h17v12H26zM22 15h13v18M31 28l4 5 4-5";
  if (/\.slides$/i.test(name)) return "M5 9h38v27H5zM11 16h16M11 22h10M31 30v-8M36 30V19M24 36v9M16 46h16";
  return "M11 6h18l9 9v33H11zM29 6v9h9";
}
