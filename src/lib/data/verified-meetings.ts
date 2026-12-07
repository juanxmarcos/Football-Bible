/**
 * Pairs of players whose meetings have been checked match by match: both were on the pitch in each.
 * For these the comparison shows the checked list, not every match between their teams.
 * Dates are the days the matches were played. Exhibition matches between invitational sides are left out.
 */
export const VERIFIED_MEETINGS: { players: [string, string]; dates: string[]; source: { name: string; url: string }; checked: string }[] = [
  {
    players: ["lionel-messi", "cristiano-ronaldo"],
    source: { name: "Wikipedia: Messi–Ronaldo rivalry, head-to-head table", url: "https://en.wikipedia.org/wiki/Messi%E2%80%93Ronaldo_rivalry#Head-to-head" },
    checked: "2026-12-07",
    dates: [
      "2008-04-23", "2008-04-29", "2009-05-27", "2009-11-29", "2010-04-10", "2010-11-29", "2011-02-09", "2011-04-16", "2011-04-20", "2011-04-27", "2011-05-03", "2011-08-14",
      "2011-08-17", "2011-12-10", "2012-01-18", "2012-01-25", "2012-04-21", "2012-08-23", "2012-08-29", "2012-10-07", "2013-01-30", "2013-02-26", "2013-03-02", "2013-10-26",
      "2014-03-23", "2014-10-25", "2014-11-18", "2015-03-22", "2015-11-21", "2016-04-02", "2016-12-03", "2017-04-23", "2017-08-13", "2017-12-23", "2018-05-06", "2020-12-08",
    ],
  },
];

export function verifiedMeetings(slugA: string, slugB: string) {
  return VERIFIED_MEETINGS.find((v) => v.players.includes(slugA) && v.players.includes(slugB) && slugA !== slugB) ?? null;
}
