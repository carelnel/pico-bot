# Showing the robot to other people

Demo mode is for the office, a friend's house or a stage. It does four things:

- **A show.** About a minute of faces, chest lights, arm moves and a little tune. The robot plays it
  by itself, so it works with no connection at all, and it needs no microphone or speaker.
- **A privacy curtain.** Anyone in the room can talk to it, so it keeps your calendar, reminders,
  lists, memories and messages to itself, on the robot and on the portal's screen.
- **A "Ready to demo?" check.** The evening before, it tells you what will work at the office and
  what to fix first.
- **Good manners on bad Wi-Fi.** No error faces when the phone hotspot drops, and a way to carry on
  without it.

Everything is on the **Demo mode** page of the portal (under Connections).

## The evening before

1. Open **Demo mode** and read **Ready to demo?**. Each line is green, or says what to do.
2. Set up an away address if you want it to talk and take commands at the office
   ([Taking the robot away from home](away.md)). Without one it still plays the show and reacts to
   touch, but it can't reach your server from there.
3. Teach it your phone's hotspot while it is still at home: **Add your phone's hotspot** on the same
   page. A robot that only knows your home Wi-Fi has nothing to join at the office.
4. Press **Preview the show** to watch it in the browser, then **Play on** your robot to see it for
   real. Switch off the acts you don't want, and change the words on its face and chest. Add your
   logo under **Your logo in the show**: it comes up after hello and again at the end.
5. Pack the power supply and the cable it runs on at home.

## Starting a demo

Either press **Start the demo** (until you switch it off, or for 1, 2 or 4 hours), or do nothing:
with **Switch on by itself when a robot is away from home** on, a robot that checks in through the
away address goes into demo mode there and comes out of it when it is back on your own Wi-Fi.

While a demo is on, every page of the portal says so at the top.

## The show

Three ways to start it:

- **Play on (robot)** on the Demo mode page.
- Say **"do your show"**, "show off" or "show them what you can do".
- During a demo, on the robot itself: **press its talk button, or hold its head**, when it has no
  microphone or can't reach the server. This is the one that always works.

A tap on its head, the talk button, or **Stop** on the page ends it.

| Act | What happens |
| --- | --- |
| Waking up | It wakes, spots the audience, waves, and shows your greeting on its face, then your logo if you picked one |
| Feelings | A run through its faces: in love, thrilled, cross, sad, dizzy, cheeky |
| Thinking | The little neural network lights up, then: an idea |
| Chest light show | Fireworks, a rocket, rain and sunshine, then your message scrolls across its chest |
| Clock and weather | Its face turns into a watch, then into the weather (skipped if it has not been told the time) |
| Dance | Arms going, music on its chest and a little tune |
| Goodbye | A wink, a wave and your last words |

A robot with no speaker skips the beeps, one with no arms skips the moves, and the rest still plays.

## What stays private

During a demo the robot answers these with a wink and "that one is private":

| Kept private | Means |
| --- | --- |
| Calendar | What's on today, your next meeting, the morning briefing, meeting alerts |
| Reminders and alarms | It won't read them out, ring them or change them |
| Shopping and to-do lists | It won't read them out, and nobody can add to them or clear them |
| Memories and diary | What it knows about you stays out of its answers, birthdays included (it won't count down to yours or anyone else's), and it learns nothing new from the room |
| Messages from other systems | Home Assistant, scripts and anything else that sends it a message |

It also stops calling whoever is talking by your name, since that may be anybody.

Each one has its own switch under **What stays private**. Nobody in the room can start an update.

What still works: timers, reminders up to an hour away ("remind me in a minute to clap"), the time,
the weather, jokes, games, faces and chest drawings, and conversation if it has an AI. The AI is told
it has guests, and is not given your memories, diary, lists or calendar.

Nothing is lost. A reminder or meeting that comes up during the demo is held, and the robot tells
you once the demo is over and it is back home. Afterwards, **After the demo** on the page can clear
what the audience said and the reminders they made.

On the portal, the Today and Memory pages are covered and the home page blurs your reminder and
meeting, until you press **Show my things**.

## When the connection lets you down

A phone hotspot in a meeting room is the weakest part of any demo. In demo mode:

- There is no Wi-Fi symbol on its chest, no "WI-FI ?" and no setup code on its face. It looks for
  the hotspot quietly, for ten minutes, before it offers its own setup hotspot.
- Cut off from the server it still blinks, looks around and does a little something every twenty
  seconds or so.
- The talk button, or holding its head, plays the show.
- Switched on before the hotspot is up, it starts anyway and joins when the hotspot appears.
- A button you pressed in the portal while it was out of reach is dropped after half a minute,
  instead of going off later out of the blue.
- A question that gets no answer ends in a puzzled look after forty seconds at most.

### Hotspot tips

- The robot only uses **2.4 GHz**. On an iPhone, switch on **Maximize Compatibility** under Personal
  Hotspot, and keep that screen open while the robot joins: iPhones stop advertising the hotspot
  when nothing is connected.
- A hotspot name with an apostrophe ("Siobhan's iPhone") works; the robot matches the curly and the
  straight kind.
- Switch the hotspot on first, then power the robot, and give it half a minute.
- A power bank works if it does not switch itself off at low current. Many do after half a minute,
  so try yours at home for ten minutes first.

## Looking its best

**Stay awake** keeps it from dozing off or turning into a clock in the middle of a demo. **Full
brightness** turns the screen and chest up for a bright office, whatever they are set to at home.
Both only apply while a demo is on.

## What has not been tried on a real robot

The show, the dropped-hotspot behaviour and the cold start without Wi-Fi are tested with the real
firmware running on a PC (see [How it works](development.md)), not yet on a FireBeetle with a real
phone hotspot. Try the whole thing at home with your phone before the day.
