// Built-in solo ball work for players: drills one player can do alone with
// a ball (some add a wall or a few cones). Standard ball-mastery, wall and
// juggling exercises; coaches add their own picks from the team's drill
// library on top (see useSkillDrills). Times are suggestions, not a plan.
//
// Shape: { id, name, group, min, gear[], steps[], cues[], harder }
//   group: "mastery" | "wall" | "juggling" | "dribbling" | "turns"
//   min:   suggested minutes for one round (used by the timer)

export const TOUCH_GROUPS = [
  { id: "mastery", label: "Ball mastery" },
  { id: "wall", label: "Wall work" },
  { id: "juggling", label: "Juggling" },
  { id: "dribbling", label: "Dribbling" },
  { id: "turns", label: "Turns" },
];

export const TOUCH_DRILLS = [
  {
    id: "toe-taps", name: "Toe taps", group: "mastery", min: 2, gear: ["Ball"],
    steps: ["Ball still in front of you.", "Tap the top of the ball with the sole of one foot, then the other, hopping lightly.", "Go 30 seconds on, 15 seconds rest."],
    cues: ["Stay on the balls of your feet", "Light taps, the ball barely moves", "Eyes up between taps"],
    harder: "Move the ball in a circle around you while you tap.",
  },
  {
    id: "inside-inside", name: "Inside-inside (bells)", group: "mastery", min: 2, gear: ["Ball"],
    steps: ["Ball between your feet.", "Pass it side to side with the inside of each foot, hopping as you go.", "30 seconds on, 15 seconds rest."],
    cues: ["Small touches, close to your body", "Knees bent", "Speed up only when it's clean"],
    harder: "Travel forward, then backward, while you keep it going.",
  },
  {
    id: "sole-rolls", name: "Sole rolls", group: "mastery", min: 2, gear: ["Ball"],
    steps: ["Roll the ball across your body with the sole of one foot.", "Stop it with the inside of the other foot.", "Roll it back with that foot's sole. Keep going side to side."],
    cues: ["Roll, don't kick", "Plant foot stays light", "Use both feet equally"],
    harder: "Add a small hop each time you switch feet.",
  },
  {
    id: "pull-push", name: "Pull-push", group: "mastery", min: 2, gear: ["Ball"],
    steps: ["Pull the ball back with your sole.", "Push it forward with your laces or inside of the same foot.", "Ten in a row, then switch feet."],
    cues: ["Pull it to the side of your standing foot", "Push only a short way", "Stay balanced over the ball"],
    harder: "Pull back, then push it out with the outside of the foot to the side.",
  },
  {
    id: "wall-one-two", name: "One-touch wall passes", group: "wall", min: 3, gear: ["Ball", "Wall"],
    steps: ["Stand 3–5 steps from a wall.", "Pass with the inside of your foot and pass the rebound back first time.", "Count clean passes in a row; switch feet every 20."],
    cues: ["Ankle locked, toe up", "Hit the middle of the ball", "Stay on your toes, ready for a bad bounce"],
    harder: "Step back two paces, or alternate feet every pass.",
  },
  {
    id: "wall-receive", name: "Receive and pass", group: "wall", min: 3, gear: ["Ball", "Wall"],
    steps: ["Pass against the wall.", "Take the rebound across your body with one touch, out of your feet.", "Pass again with the other foot. Keep going."],
    cues: ["Open your body before the ball arrives", "First touch goes where you want to play next", "Check over your shoulder before each touch"],
    harder: "Use the outside of the foot for the first touch.",
  },
  {
    id: "wall-weak", name: "Weak-foot wall work", group: "wall", min: 3, gear: ["Ball", "Wall"],
    steps: ["Only use your weaker foot.", "Two touches: control, then pass back against the wall.", "Count passes in a row and try to beat your best."],
    cues: ["Same technique as your strong foot", "Slow it down until it's clean", "Little and often beats one long session"],
    harder: "One touch only, weak foot only.",
  },
  {
    id: "juggle-ladder", name: "Juggling ladder", group: "juggling", min: 4, gear: ["Ball"],
    steps: ["Juggle with your feet; let it bounce once between touches if you need to.", "Count your best in a row.", "Each round, try to add one more than your last best."],
    cues: ["Toe slightly up, hit with the laces", "Ball stays below your waist", "Soft knees"],
    harder: "Alternate right, left, thigh, thigh, head.",
  },
  {
    id: "juggle-catch", name: "Kick-and-catch", group: "juggling", min: 2, gear: ["Ball"],
    steps: ["Drop the ball onto your laces, kick it up once and catch it.", "Then twice before catching. Then three times.", "Start again at one when you drop it."],
    cues: ["Same height every touch", "Watch the ball onto your foot", "Use both feet"],
    harder: "Catch it on your foot instead of your hands.",
  },
  {
    id: "cone-slalom", name: "Cone slalom", group: "dribbling", min: 3, gear: ["Ball", "5 cones (or shoes)"],
    steps: ["Set 5 cones in a line, a step and a half apart.", "Dribble through using only the inside of your feet; come back using only the outside.", "Then one foot only, both ways."],
    cues: ["Touch the ball every step", "Head up as you pass each cone", "Speed up after the last cone"],
    harder: "Cones closer together, or sole rolls through them.",
  },
  {
    id: "box-dribble", name: "Box dribble", group: "dribbling", min: 3, gear: ["Ball", "4 cones"],
    steps: ["Make a small square, about 5 steps a side.", "Dribble around it, changing direction at every cone.", "Use a different turn or move at each corner."],
    cues: ["Slow into the cone, fast out", "Keep the ball on the side away from the cone", "Use both feet"],
    harder: "Call out a move before each cone and do that one.",
  },
  {
    id: "turn-series", name: "Turn series", group: "turns", min: 4, gear: ["Ball", "2 cones"],
    steps: ["Two cones about 10 steps apart.", "Dribble to a cone, turn, dribble back. One turn type per round:", "Inside hook, outside hook, drag back (sole), Cruyff, step over."],
    cues: ["Lower your hips into the turn", "Explode out for two quick touches", "Check your shoulder before you turn"],
    harder: "Do the turn with your weaker foot only.",
  },
];

// A quick session: one drill from each group, in a set order. Used by
// "Start a 15-minute session".
export function quickSession(drills = TOUCH_DRILLS) {
  const order = ["mastery", "wall", "dribbling", "turns", "juggling"];
  return order.map((g) => drills.find((d) => d.group === g)).filter(Boolean);
}
