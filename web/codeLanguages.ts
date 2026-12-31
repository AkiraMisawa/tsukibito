import { registerCustomLanguage, setCustomExtension } from "@pierre/diffs";

/** Names that the library doesn't know, or takes for another language, by what is in such files */
const EXTENSIONS = {
  xml: "csproj fsproj vbproj vcxproj props targets slnx nuspec config resx xaml xsd svg",
  json: "ipynb",
  matlab: "m",
  vb: "cls frm vba",
} as const;
for (const [language, names] of Object.entries(EXTENSIONS)) {
  for (const name of names.split(" ")) setCustomExtension(name, language as keyof typeof EXTENSIONS);
}

/** A solution of Visual Studio, for which the library has no language */
const SOLUTION = {
  name: "sln",
  scopeName: "source.sln",
  repository: {},
  patterns: [
    { name: "comment.line", match: "^#.*" },
    { name: "keyword.control", match: "^\\s*(?:End)?(?:Project|Global)(?:Section)?\\b" },
    { name: "entity.name.function", match: "(?<=Section\\()\\w+" },
    { name: "string.quoted", match: '"[^"]*"' },
    { name: "constant.numeric", match: "(?<== )(?:[\\d.]+|TRUE|FALSE)\\s*$" },
  ],
};
registerCustomLanguage("sln", () => Promise.resolve({ default: [SOLUTION] }), ["sln"]);
