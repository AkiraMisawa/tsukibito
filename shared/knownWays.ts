/** How a condition was verified in a repository, so that the next request needn't find that out again */
export type KnownWay = {
  id: string;
  /** The place of the repository */
  repository: string;
  /** The condition that it has shown last */
  what: string;
  /** In words, as whoever verified it has said */
  how: string;
  /** What ran for that, from the folder of the copy. None if only pictures of the web app have shown it */
  commands: string[];
  /** Whether the user wants it like this */
  isUsersWay?: boolean;
  since: string;
  /** When it was last used */
  last: string;
  /** In how many requests */
  uses: number;
};
