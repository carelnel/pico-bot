// Built-in voice commands: things the robot answers straight away, without asking the AI. They're
// quick (no waiting for Claude or OpenAI), they work with the AI switched off, and each personality
// answers them in its own words (the "Replies" section of its file).
//
// Matching is deliberately strict: the whole sentence has to be the command ("what time is it"),
// so "what time is it in Tokyo" still goes to the AI, which can answer it properly.

import { defaultReplies } from './replies'
import type { SpokenWhen } from './when'
import { parseWhen } from './when'
import { cityZones, tryConvert } from './extras'
import type { AskedDates, Topic } from './facts'
import { askedDates, topicAsked } from './facts'
import { matchEventChange } from './events'
import type { ListName } from './lists'
import { findList, matchListNames, ownPattern, putListLast } from './lists'
import { matchSounds, takeLength } from './sounds'
import type { Place, Places } from './rooms'
import { matchPlaces, placeOf } from './rooms'
import type { HomeAsk, KnownHome } from './home'
import { matchHome } from './home'

export const commandGroups = ['Everyday', 'Reminders & timers', 'Your day', 'Lists & notes', 'Your home', 'Sound & light', 'Music', 'Focus', 'The robot', 'Fun', 'Chat'] as const

export interface VoiceCommand {
  key: string
  title: string
  group: (typeof commandGroups)[number]
  /** Things to say. The first is shown big on the cheat sheet. */
  examples: string[]
  /** What happens, in a sentence. */
  does: string
  /** Reply keys in the personality files this command uses. */
  replies: string[]
  /** How the robot looks while answering. */
  expression: string
  chest: string
  gesture?: string
  needs?: string
}

export const voiceCommands: VoiceCommand[] = [
  { key: 'time', title: 'The time', group: 'Everyday', examples: ['What time is it?', 'What\'s the time?'], does: 'Says the time the way people do ("twenty past three"), then shows the clock face for a few seconds.', replies: ['time'], expression: 'neutral', chest: 'speaking' },
  { key: 'date', title: 'The date', group: 'Everyday', examples: ['What\'s the date?', 'What day is it?'], does: 'Says the day and date.', replies: ['date'], expression: 'neutral', chest: 'speaking' },
  { key: 'weather', title: 'The weather', group: 'Everyday', examples: ['What\'s the weather like?', 'Is it going to rain?', 'How cold is it?'], does: 'Now and later today, and shows a weather icon on the chest.', replies: ['weather', 'weather_off'], expression: 'happy', chest: 'sun', needs: 'A place set on the Weather & calendar page' },
  { key: 'timer_set', title: 'Start a timer', group: 'Reminders & timers', examples: ['Set a timer for 5 minutes', 'Set a pasta timer for ten minutes', 'Timer for an hour and a half'], does: 'Counts down on its face and calls out when it ends, with the minutes left on its chest. Name it ("a pasta timer for ten minutes") to run several at once.', replies: ['timer_set', 'timer_done'], expression: 'happy', chest: 'notification' },
  { key: 'timer_left', title: 'Time left', group: 'Reminders & timers', examples: ['How long is left?', 'How much time is left on the timer?'], does: 'Says how long the timer has to go, and puts it back on its face.', replies: ['timer_left', 'timer_none'], expression: 'neutral', chest: 'speaking' },
  { key: 'timer_cancel', title: 'Cancel the timer', group: 'Reminders & timers', examples: ['Cancel the timer', 'Cancel the pasta timer', 'Cancel all timers'], does: 'Stops the countdown.', replies: ['timer_cancel', 'timer_none'], expression: 'neutral', chest: 'speaking' },
  { key: 'volume_up', title: 'Louder', group: 'The robot', examples: ['Louder', 'Volume up', 'Speak up'], does: 'Turns the speaker up a notch.', replies: ['volume_up'], expression: 'happy', chest: 'speaking', needs: 'A speaker' },
  { key: 'volume_down', title: 'Quieter', group: 'The robot', examples: ['Quieter', 'Volume down', 'Too loud'], does: 'Turns the speaker down a notch.', replies: ['volume_down'], expression: 'neutral', chest: 'speaking', needs: 'A speaker' },
  { key: 'sleep', title: 'Go to sleep', group: 'The robot', examples: ['Go to sleep', 'Good night'], does: 'Sleepy face, dimmed screen, sleeping chest. The wake word or a tap wakes it.', replies: ['sleep'], expression: 'sleepy', chest: 'sleeping' },
  { key: 'stop', title: 'Never mind', group: 'The robot', examples: ['Never mind', 'Stop', 'Be quiet'], does: 'A short "okay" and back to idle.', replies: ['stop'], expression: 'neutral', chest: 'off' },
  { key: 'repeat', title: 'Say it again', group: 'The robot', examples: ['Say that again', 'What did you say?'], does: 'Repeats its last answer.', replies: ['repeat', 'repeat_none'], expression: 'neutral', chest: 'speaking' },
  { key: 'switch', title: 'Change personality', group: 'The robot', examples: ['Switch to Grumble', 'Change personality to Reginald', 'Next personality'], does: 'Swaps this robot to another personality. The new one says hello.', replies: ['switch', 'switch_unknown'], expression: 'surprised', chest: 'notification', gesture: 'flap' },
  { key: 'false_wake', title: 'That wasn\'t me', group: 'The robot', examples: ['That wasn\'t me', 'I wasn\'t talking to you', 'Nobody called you'], does: 'It woke up by mistake: it goes quiet, and marks that wake-up as a false one on the Wake word page.', replies: ['false_wake', 'false_wake_none'], expression: 'shy', chest: 'off', needs: 'The wake word' },
  { key: 'help', title: 'What can you do?', group: 'The robot', examples: ['What can you do?', 'Help'], does: 'Lists a few of these commands out loud.', replies: ['help'], expression: 'happy', chest: 'speaking' },
  { key: 'joke', title: 'Tell a joke', group: 'Fun', examples: ['Tell me a joke', 'Make me laugh'], does: 'A joke from its personality file (no AI needed).', replies: ['joke'], expression: 'wink', chest: 'happy', gesture: 'flap' },
  { key: 'coin', title: 'Flip a coin', group: 'Fun', examples: ['Flip a coin', 'Heads or tails?'], does: 'Heads or tails, fair and square. The coin spins on its face.', replies: ['coin'], expression: 'surprised', chest: 'happy' },
  { key: 'dice', title: 'Roll a dice', group: 'Fun', examples: ['Roll a dice', 'Roll the die'], does: 'A number from one to six, with the die tumbling on its face.', replies: ['dice'], expression: 'surprised', chest: 'happy' },
  { key: 'dance', title: 'Dance', group: 'Fun', examples: ['Dance!', 'Show me your moves'], does: 'A dance with its arms, and a happy chest.', replies: ['dance'], expression: 'happy', chest: 'happy', gesture: 'dance' },
  { key: 'show_off', title: 'Do your show', group: 'Fun', examples: ['Do your show', 'Show off', 'Show them what you can do'], does: 'Its party piece: about a minute of faces, chest lights, arms and a little tune, played by the robot itself. A tap on its head or the talk button stops it. Set it up on the Demo page.', replies: ['show', 'show_cant'], expression: 'excited', chest: 'sparkle' },
  { key: 'hello', title: 'Say hello', group: 'Chat', examples: ['Hello', 'Good morning'], does: 'A greeting in character.', replies: ['hello'], expression: 'happy', chest: 'heartbeat', gesture: 'wave' },
  { key: 'how_are_you', title: 'How are you?', group: 'Chat', examples: ['How are you?', 'How\'s it going?'], does: 'How it\'s feeling today.', replies: ['how_are_you'], expression: 'happy', chest: 'heartbeat' },
  { key: 'who_are_you', title: 'Who are you?', group: 'Chat', examples: ['Who are you?', 'What\'s your name?'], does: 'Introduces itself.', replies: ['who_are_you'], expression: 'happy', chest: 'heartbeat', gesture: 'wave' },
  { key: 'talk_start', title: 'Have a conversation', group: 'Chat', examples: ['Let\'s talk', 'Let\'s have a conversation', 'Conversation mode'], does: 'Keeps listening after every answer, without a button or its wake word, until you say nothing or "that\'s all".', replies: ['talk_start'], expression: 'happy', chest: 'heartbeat', needs: 'A microphone' },
  { key: 'thanks', title: 'Thank you', group: 'Chat', examples: ['Thanks', 'Thank you'], does: 'A short "you\'re welcome", in character.', replies: ['thanks'], expression: 'happy', chest: 'heartbeat' },
  { key: 'praise', title: 'Good robot', group: 'Chat', examples: ['Good robot', 'Well done', 'You\'re the best'], does: 'It takes the compliment.', replies: ['praise'], expression: 'love', chest: 'happy', gesture: 'flap' },
  { key: 'love', title: 'I love you', group: 'Chat', examples: ['I love you'], does: 'Heart eyes, heart chest.', replies: ['love'], expression: 'love', chest: 'heartbeat' },
  { key: 'weather_tomorrow', title: 'Tomorrow\'s weather', group: 'Everyday', examples: ['What\'s the weather tomorrow?', 'Will it rain tomorrow?'], does: 'Tomorrow\'s forecast, with its icon on the chest.', replies: ['weather_tomorrow', 'weather_off'], expression: 'happy', chest: 'sun', needs: 'A place set on the Weather & calendar page' },
  { key: 'weather_week', title: 'The forecast', group: 'Everyday', examples: ['What\'s the forecast?', 'Weather this week'], does: 'The next three days in a sentence each.', replies: ['weather_week', 'weather_off'], expression: 'happy', chest: 'partly', needs: 'A place set on the Weather & calendar page' },
  { key: 'timer_list', title: 'Which timers are running', group: 'Reminders & timers', examples: ['What timers are running?', 'List my timers'], does: 'Names every running timer and how long each has left.', replies: ['timer_list', 'timer_none'], expression: 'neutral', chest: 'timer' },
  { key: 'remind_set', title: 'Remind me', group: 'Reminders & timers', examples: ['Remind me to call mum at three', 'Remind me in 20 minutes to check the oven', 'Remind me every weekday at 8 to take my pills'], does: 'Keeps it on the server and tells you when the time comes: out loud, softly or only on its face, depending on the sound mode.', replies: ['remind_set', 'remind_when', 'reminder_due'], expression: 'happy', chest: 'check' },
  { key: 'remind_list', title: 'My reminders', group: 'Reminders & timers', examples: ['What are my reminders?', 'Do I have any reminders?'], does: 'Reads out what is waiting.', replies: ['remind_list', 'remind_none'], expression: 'neutral', chest: 'speaking' },
  { key: 'remind_cancel', title: 'Cancel a reminder', group: 'Reminders & timers', examples: ['Cancel the reminder about the oven', 'Cancel all my reminders'], does: 'Takes one off, or all of them.', replies: ['remind_cancel', 'remind_cancel_none'], expression: 'neutral', chest: 'check' },
  { key: 'alarm_set', title: 'Set an alarm', group: 'Reminders & timers', examples: ['Set an alarm for 7 am', 'Wake me up at half past six', 'Alarm every weekday at 6 45'], does: 'Goes off at that time, and again every half minute until you tap it or say stop.', replies: ['alarm_set', 'alarm_due'], expression: 'happy', chest: 'alarm' },
  { key: 'alarm_list', title: 'My alarms', group: 'Reminders & timers', examples: ['What alarms do I have?', 'Is my alarm set?'], does: 'Says which alarms are set.', replies: ['alarm_list', 'alarm_none'], expression: 'neutral', chest: 'alarm' },
  { key: 'alarm_cancel', title: 'Cancel the alarm', group: 'Reminders & timers', examples: ['Cancel my alarm', 'Turn off the alarm'], does: 'Cancels the next alarm ("all my alarms" for every one).', replies: ['alarm_cancel', 'alarm_none'], expression: 'neutral', chest: 'check' },
  { key: 'snooze', title: 'Snooze', group: 'Reminders & timers', examples: ['Snooze', 'Remind me later', 'Five more minutes'], does: 'Brings back the reminder or alarm that just went off, a little later.', replies: ['snooze', 'snooze_none'], expression: 'sleepy', chest: 'timer' },
  { key: 'agenda_today', title: 'What\'s on today', group: 'Your day', examples: ['What\'s on today?', 'What does my day look like?', 'Any meetings today?'], does: 'Reads today\'s calendar, in order.', replies: ['agenda', 'agenda_none'], expression: 'neutral', chest: 'calendar', needs: 'A calendar link, or events in the robot\'s own calendar' },
  { key: 'agenda_tomorrow', title: 'What\'s on tomorrow', group: 'Your day', examples: ['What\'s on tomorrow?', 'What do I have tomorrow?'], does: 'Tomorrow\'s calendar.', replies: ['agenda', 'agenda_none'], expression: 'neutral', chest: 'calendar', needs: 'A calendar link, or events in the robot\'s own calendar' },
  { key: 'next_event', title: 'What\'s next', group: 'Your day', examples: ['What\'s next?', 'When is my next meeting?'], does: 'The next thing in your calendar and when it starts.', replies: ['next_event', 'next_none'], expression: 'neutral', chest: 'calendar', needs: 'A calendar link, or events in the robot\'s own calendar' },
  { key: 'briefing', title: 'The day ahead', group: 'Your day', examples: ['Brief me', 'What\'s the plan today?', 'Give me the rundown'], does: 'The weather, today\'s calendar and today\'s reminders in one go. It can also say this by itself each morning.', replies: ['briefing_intro', 'briefing_quiet'], expression: 'happy', chest: 'calendar' },
  { key: 'event_add', title: 'Add to the calendar', group: 'Your day', examples: ['Add lunch with Sam to my calendar tomorrow at one', 'Schedule a dentist appointment on Friday at 10', 'Put the school play in the calendar on Thursday at six'], does: 'Saves it in the robot\'s own calendar (which your phone can subscribe to), or straight into a CalDAV calendar.', replies: ['event_add', 'event_when'], expression: 'happy', chest: 'calendar' },
  { key: 'event_cancel', title: 'Cancel an event', group: 'Your day', examples: ['Cancel lunch with Sam', 'Cancel my meeting on Friday', 'Take the dentist off my calendar'], does: 'Takes it out of the robot\'s own calendar, or out of your CalDAV calendar if that is set up. If several fit, it asks which one. "Undo that" puts it back.', replies: ['event_cancel', 'event_which', 'event_none', 'event_readonly', 'event_repeats', 'event_change_failed', 'event_half'], expression: 'happy', chest: 'check' },
  { key: 'event_move', title: 'Move an event', group: 'Your day', examples: ['Move lunch with Sam to three', 'Move the dentist to Friday at ten', 'Push my next meeting back half an hour'], does: 'Changes the day, the time or both. Straight after adding or hearing about one, "make it four" or "move it to Friday" will do. Calendars added as a link are for reading only, and it says so.', replies: ['event_move', 'event_move_when', 'event_which', 'event_none', 'event_readonly', 'event_repeats', 'event_change_failed', 'event_half'], expression: 'happy', chest: 'calendar' },
  { key: 'event_undo', title: 'Undo a calendar change', group: 'Your day', examples: ['Undo the calendar change', 'Put the meeting back'], does: 'Puts back the last event you cancelled or moved. Straight after the change, "undo that" is enough.', replies: ['event_undo', 'event_undo_none'], expression: 'happy', chest: 'calendar' },
  { key: 'missed', title: 'What did I miss?', group: 'Your day', examples: ['What did I miss?', 'Catch me up'], does: 'Reads out what it held back while do not disturb was on or it was muted.', replies: ['missed', 'missed_none'], expression: 'neutral', chest: 'notification' },
  { key: 'list_add', title: 'Add to a list', group: 'Lists & notes', examples: ['Add milk to the shopping list', 'Put "renew passport" on my to-do list', 'I need to buy batteries'], does: 'The shopping and to-do lists are always there, and you can have others with names of your own. They are all on the Today page of the portal.', replies: ['list_add'], expression: 'happy', chest: 'check' },
  { key: 'list_read', title: 'Read a list', group: 'Lists & notes', examples: ['What\'s on the shopping list?', 'Read my to-do list'], does: 'Reads out what is on it.', replies: ['list_read', 'list_empty'], expression: 'neutral', chest: 'speaking' },
  { key: 'list_remove', title: 'Take something off', group: 'Lists & notes', examples: ['Take milk off the shopping list', 'Cross off renew passport'], does: 'Removes it from the list.', replies: ['list_remove', 'list_remove_none', 'list_done'], expression: 'neutral', chest: 'check' },
  { key: 'list_clear', title: 'Clear a list', group: 'Lists & notes', examples: ['Clear the shopping list'], does: 'Empties the list.', replies: ['list_clear'], expression: 'neutral', chest: 'check' },
  { key: 'list_new', title: 'Make a list of your own', group: 'Lists & notes', examples: ['Make a packing list', 'Make a list called gifts', 'Add sunscreen to the packing list'], does: 'Starts a list with a name you choose. After that everything works as for the shopping list: add, read out, take off, clear. Adding to a list that isn\'t there yet starts it too.', replies: ['list_new', 'list_there', 'list_started'], expression: 'happy', chest: 'check' },
  { key: 'list_names', title: 'Which lists?', group: 'Lists & notes', examples: ['What lists do I have?', 'Read me my lists'], does: 'Names your lists and says how much is on each.', replies: ['list_names', 'list_unknown'], expression: 'thinking', chest: 'check' },
  { key: 'list_rename', title: 'Rename a list', group: 'Lists & notes', examples: ['Rename the packing list to camping'], does: 'Gives one of your own lists another name. What is on it stays.', replies: ['list_rename'], expression: 'happy', chest: 'check' },
  { key: 'list_delete', title: 'Delete a list', group: 'Lists & notes', examples: ['Delete the packing list'], does: 'Removes one of your own lists with everything on it. The shopping and to-do lists can only be emptied. "Undo that" brings it back.', replies: ['list_delete', 'list_undo', 'list_undo_none'], expression: 'happy', chest: 'check' },
  { key: 'remember', title: 'Remember this', group: 'Lists & notes', examples: ['Remember that the spare key is under the blue pot', 'Make a note: the plumber comes on Tuesday'], does: 'Keeps it, and the AI knows it from then on ("where\'s the spare key?").', replies: ['remember'], expression: 'thinking', chest: 'check' },
  { key: 'recall', title: 'What do you remember?', group: 'Lists & notes', examples: ['What do you remember?', 'What do you know about my work?', 'What do you know about my family?'], does: 'Reads back what is in its memory: the latest things, or one category (people, work, home, plans, what you like).', replies: ['recall', 'recall_topic', 'recall_none', 'recall_topic_none'], expression: 'thinking', chest: 'speaking' },
  { key: 'forget', title: 'Forget that', group: 'Lists & notes', examples: ['Forget that', 'Forget about the plumber', 'Forget everything I told you'], does: 'Drops the last thing, the ones that match, or all of it.', replies: ['forget', 'forget_none'], expression: 'neutral', chest: 'check' },
  { key: 'mute', title: 'Mute', group: 'Sound & light', examples: ['Mute', 'Mute yourself', 'Sound off'], does: 'Not a sound until you unmute it. Answers and alerts still show on its face and chest.', replies: ['mute'], expression: 'neutral', chest: 'mute' },
  { key: 'unmute', title: 'Unmute', group: 'Sound & light', examples: ['Unmute', 'Sound on', 'You can talk again'], does: 'Its voice comes back.', replies: ['unmute'], expression: 'happy', chest: 'speaking' },
  { key: 'mode_soft', title: 'Soft mode', group: 'Sound & light', examples: ['Quiet mode', 'Keep it down', 'Use your inside voice'], does: 'Reminders and alerts are said quietly; small things are only shown.', replies: ['mode_soft'], expression: 'shy', chest: 'speaking' },
  { key: 'mode_visual', title: 'Visual only', group: 'Sound & light', examples: ['Silent mode', 'Visual only', 'Show me, don\'t tell me'], does: 'Alerts never make a sound: its face and chest show them, and the words scroll across the chest.', replies: ['mode_visual'], expression: 'wink', chest: 'mute' },
  { key: 'mode_dnd', title: 'Do not disturb', group: 'Sound & light', examples: ['Do not disturb', 'Do not disturb for an hour', 'Leave me alone for 30 minutes'], does: 'Holds everything back except your own timers and alarms (which only show). Ask "what did I miss?" afterwards.', replies: ['mode_dnd', 'mode_dnd_for'], expression: 'neutral', chest: 'mute' },
  { key: 'mode_normal', title: 'Back to normal', group: 'Sound & light', examples: ['Normal mode', 'You can disturb me again', 'Back to normal'], does: 'Alerts are spoken again, and it tells you what it held back.', replies: ['mode_normal'], expression: 'happy', chest: 'speaking' },
  { key: 'mode_status', title: 'Which mode?', group: 'Sound & light', examples: ['What mode are you in?', 'Are you muted?'], does: 'Says whether it is talking normally, keeping quiet, only showing things or on do not disturb.', replies: ['mode_status'], expression: 'neutral', chest: 'speaking' },
  { key: 'volume_set', title: 'Set the volume', group: 'Sound & light', examples: ['Volume 50 percent', 'Set the volume to 80'], does: 'Sets the speaker volume.', replies: ['volume_set'], expression: 'neutral', chest: 'speaking', needs: 'A speaker' },
  { key: 'brighter', title: 'Brighter', group: 'Sound & light', examples: ['Brighter', 'Too dark', 'Turn the brightness up'], does: 'Screen and chest a notch brighter.', replies: ['brighter'], expression: 'surprised', chest: 'sparkle' },
  { key: 'dimmer', title: 'Dimmer', group: 'Sound & light', examples: ['Dimmer', 'Too bright', 'Dim the screen'], does: 'Screen and chest a notch dimmer.', replies: ['dimmer'], expression: 'sleepy', chest: 'night' },
  { key: 'brightness_set', title: 'Set the brightness', group: 'Sound & light', examples: ['Brightness 40 percent'], does: 'Sets the screen brightness; the chest follows.', replies: ['brightness_set'], expression: 'neutral', chest: 'sparkle' },
  { key: 'focus_start', title: 'Focus session', group: 'Focus', examples: ['Start a focus session', 'Focus for 45 minutes', 'Pomodoro', 'Three rounds of focus'], does: 'Do not disturb for the session, with the time left on its face, then it tells you to take a break and when the break is over. "Pomodoro" is a set of rounds with breaks between (four, unless you change it); each next round starts by itself.', replies: ['focus_start', 'focus_start_rounds', 'focus_done', 'focus_round_done', 'focus_set_done', 'break_done', 'break_done_next', 'break_idea'], expression: 'thinking', chest: 'focus' },
  { key: 'focus_pause', title: 'Pause or carry on', group: 'Focus', examples: ['Pause the focus session', 'Back to work'], does: 'Holds the countdown (and lifts do not disturb) when something interrupts you; "back to work" carries on where it stopped.', replies: ['focus_pause', 'focus_resume', 'focus_none'], expression: 'neutral', chest: 'focus' },
  { key: 'focus_resume', title: 'Carry on focusing', group: 'Focus', examples: ['Back to work', 'Resume the focus session'], does: 'Carries on a paused session.', replies: ['focus_resume', 'focus_none'], expression: 'thinking', chest: 'focus' },
  { key: 'focus_skip', title: 'Skip the break', group: 'Focus', examples: ['Skip the break', 'Next round'], does: 'Ends a break early; the next round starts if there is one.', replies: ['focus_skip', 'focus_skip_end', 'focus_no_break'], expression: 'excited', chest: 'focus' },
  { key: 'focus_status', title: 'How is the session going?', group: 'Focus', examples: ['How long is left in my focus session?', 'Which round am I on?'], does: 'Says the round, whether it is a session or a break, and how long is left.', replies: ['focus_left', 'focus_round_left', 'break_left', 'focus_paused_left', 'focus_none'], expression: 'neutral', chest: 'focus' },
  { key: 'stretch', title: 'A guided stretch', group: 'Focus', examples: ['Let\'s stretch', 'Lead me through a stretch'], does: 'About a minute of stretching at your desk. It shows each move with its own arms and waits while you hold it. Stop it with the talk button; "carry on" picks it up again.', replies: ['stretch_start', 'stretch_resume'], expression: 'excited', chest: 'happy', needs: 'Arms make it better' },
  { key: 'focus_stop', title: 'Stop focusing', group: 'Focus', examples: ['Stop the focus session', 'End focus'], does: 'Ends the session early.', replies: ['focus_stop', 'focus_none'], expression: 'neutral', chest: 'check' },
  { key: 'fact', title: 'Tell me a fact', group: 'Fun', examples: ['Tell me a fact', 'Teach me something'], does: 'A small fact from its personality file.', replies: ['fact'], expression: 'excited', chest: 'sparkle' },
  { key: 'compliment', title: 'Say something nice', group: 'Fun', examples: ['Compliment me', 'Say something nice'], does: 'A compliment, in character.', replies: ['compliment'], expression: 'love', chest: 'love' },
  { key: 'pep', title: 'Pep talk', group: 'Fun', examples: ['Motivate me', 'I need a pep talk'], does: 'A few words to get you going.', replies: ['pep'], expression: 'excited', chest: 'happy', gesture: 'cheer' },
  { key: 'eightball', title: 'Magic eight ball', group: 'Fun', examples: ['Magic eight ball, will it work?', 'Ask the eight ball'], does: 'Its face turns into the ball, and a yes, a no or a maybe floats up.', replies: ['eightball'], expression: 'dizzy', chest: 'thinking' },
  { key: 'rps', title: 'Rock paper scissors', group: 'Fun', examples: ['Rock paper scissors', 'Rock!', 'Scissors'], does: 'Say yours; it picks its own at the same moment and shows its hand. Honest.', replies: ['rps_ask', 'rps_win', 'rps_lose', 'rps_draw'], expression: 'excited', chest: 'happy' },
  { key: 'pick_number', title: 'Pick a number', group: 'Fun', examples: ['Pick a number between 1 and 10', 'Random number from 1 to 100'], does: 'A fair random number: the digits roll on its face and stop one by one.', replies: ['pick_number'], expression: 'thinking', chest: 'sparkle' },
  { key: 'sing', title: 'Sing', group: 'Fun', examples: ['Sing a song', 'Sing for me'], does: 'It tries. Music on the chest and a little dance.', replies: ['sing'], expression: 'happy', chest: 'music', gesture: 'dance' },
  { key: 'mood', title: 'What mood are you in?', group: 'Chat', examples: ['What mood are you in?', 'How do you feel?'], does: 'Its mood right now, which depends on the time, the weather and how much company it has had.', replies: ['mood'], expression: 'happy', chest: 'heartbeat' },
  { key: 'presence', title: 'Can you see me?', group: 'The robot', examples: ['Can you see me?', 'Is anyone there?'], does: 'With a presence sensor fitted: whether it notices somebody nearby.', replies: ['presence_yes', 'presence_no', 'presence_none'], expression: 'happy', chest: 'scan', needs: 'presence sensor' },
  { key: 'guard_start', title: 'Guard my desk', group: 'The robot', examples: ['Guard my desk', 'Keep watch'], does: 'With a presence sensor: it speaks up when somebody comes near while you are away, and counts the visits.', replies: ['guard_on', 'presence_none'], expression: 'angry', chest: 'scan', needs: 'presence sensor' },
  { key: 'guard_stop', title: 'Stop guarding', group: 'The robot', examples: ['Stand down', 'Stop guarding'], does: 'Ends the watch and says whether anyone came by. "I\'m back" does the same.', replies: ['guard_clear', 'guard_report', 'guard_none'], expression: 'happy', chest: 'check' },
  { key: 'remind_back', title: 'Remind me when I\'m back', group: 'Reminders & timers', examples: ['Remind me to call the bank when I\'m back', 'When I get back, remind me to water the plants'], does: 'With a presence sensor: it keeps the reminder until it sees you again.', replies: ['back_kept', 'presence_none'], expression: 'happy', chest: 'check', needs: 'presence sensor' },
  { key: 'lamp_on', title: 'Lamp on', group: 'Sound & light', examples: ['Lamp on', 'Be a night light'], does: 'Its whole chest lights up, as a small lamp. It goes off by itself after four hours.', replies: ['lamp_on'], expression: 'happy', chest: 'off' },
  { key: 'lamp_off', title: 'Lamp off', group: 'Sound & light', examples: ['Lamp off', 'Turn the lamp off'], does: 'Back to its usual chest animation.', replies: ['lamp_off'], expression: 'happy', chest: 'off' },
  { key: 'stats', title: 'How much have we talked?', group: 'The robot', examples: ['How much have we talked today?', 'Give me your stats'], does: 'Today\'s numbers: conversations, time at your desk, and your streak.', replies: ['stats_today', 'stats_none'], expression: 'happy', chest: 'check' },
  { key: 'health', title: 'Are you okay?', group: 'The robot', examples: ['Run a check-up', 'How is your Wi-Fi?'], does: 'How it is doing: Wi-Fi signal, memory, how long it has been running, and anything that went wrong lately.', replies: ['health_good', 'health_bad'], expression: 'thinking', chest: 'scan' },
  { key: 'version', title: 'Are you up to date?', group: 'The robot', examples: ['Are you up to date?', 'What version are you?'], does: 'Which version it runs and whether a newer one is waiting. The number is on its screen while it says it.', replies: ['version_virtual', 'version_current', 'version_behind', 'version_cable'], expression: 'thinking', chest: 'check' },
  { key: 'speedtest', title: 'Internet speed test', group: 'The robot', examples: ['Run a speed test', 'How fast is the internet?', 'Test the Wi-Fi speed'], does: 'Measures the internet line at home (download, upload and ping) with a dial on its face, then says the result. The server does the measuring, so it is always the home line, wherever the robot is.', replies: ['speedtest_start', 'speedtest_done', 'speedtest_done_plain', 'speedtest_slow', 'speedtest_failed', 'speedtest_setup', 'speedtest_busy', 'speedtest_limit'], expression: 'excited', chest: 'wifi', needs: 'Speed tests switched on, on the robot\'s page' },
  { key: 'address', title: 'Its address', group: 'The robot', examples: ['What\'s your IP address?'], does: 'Says its address on your network and shows it on its screen for a while, so you can type it over.', replies: ['address', 'address_virtual', 'address_unknown'], expression: 'happy', chest: 'wifi' },
  { key: 'network', title: 'Its Wi-Fi', group: 'The robot', examples: ['What Wi-Fi are you on?'], does: 'The name of the Wi-Fi network it is on, also on its screen, and how strong the signal is.', replies: ['network', 'network_virtual', 'network_unknown'], expression: 'happy', chest: 'wifi' },
  { key: 'portal', title: 'Where the portal is', group: 'The robot', examples: ['What\'s the address of your portal?'], does: 'The address to open in a browser for its settings, also on its screen.', replies: ['portal', 'address_unknown'], expression: 'happy', chest: 'wifi' },
  { key: 'update_self', title: 'Update yourself', group: 'The robot', examples: ['Update yourself', 'Install the update'], does: 'Fetches the newest version over Wi-Fi and restarts with it.', replies: ['update_start', 'version_current', 'version_cable'], expression: 'excited', chest: 'scan' },
  { key: 'days_together', title: 'How long have you been here?', group: 'Chat', examples: ['How old are you?', 'How long have we known each other?'], does: 'Counts the days since it was paired.', replies: ['days_together'], expression: 'love', chest: 'heartbeat' },
  { key: 'insult', title: 'Being rude to it', group: 'Chat', examples: ['Bad robot', 'You\'re useless'], does: 'It takes offence: a cross face, drooping arms, and it sulks for a few minutes. Say sorry to make up.', replies: ['insult'], expression: 'angry', chest: 'sad', gesture: 'droop' },
  { key: 'sorry', title: 'Say sorry', group: 'Chat', examples: ['Sorry', 'I didn\'t mean it'], does: 'All is forgiven, and the sulk is over.', replies: ['forgive'], expression: 'shy', chest: 'love' },
  { key: 'goodbye', title: 'Goodbye', group: 'Chat', examples: ['Goodbye', 'See you later', 'I\'m off'], does: 'A wave, a slightly sad face, and it settles down to rest until you are back.', replies: ['goodbye'], expression: 'sad', chest: 'heartbeat', gesture: 'wave' },
  { key: 'show_face', title: 'Make a face', group: 'Fun', examples: ['Make a face', 'Show me your angry face', 'Look surprised', 'Show me all your faces'], does: 'Pulls the face you name, a random one, or all sixteen in a row.', replies: ['face_show', 'face_parade'], expression: 'happy', chest: 'sparkle' },
  { key: 'show_chest', title: 'Draw on its chest', group: 'Fun', examples: ['Show a heart on your chest', 'Draw the rain', 'Show me your chest animations'], does: 'Plays the chest animation you name (your own drawings too), or a tour of them.', replies: ['chest_show', 'chest_unknown'], expression: 'happy', chest: 'sparkle' },
  { key: 'look_wear', title: 'Change its look', group: 'The robot', examples: ['Switch to your evening look', 'Put on the work look', 'Change your look'], does: 'Puts on a whole look you saved on the Face & chest page: face, chest and clock at once. Without a name it takes the next one.', replies: ['look_on', 'look_unknown', 'look_none'], expression: 'happy', chest: 'sparkle', needs: 'A look saved on the Face & chest page' },
  { key: 'look_own', title: 'Back to its own face', group: 'The robot', examples: ['Use your normal eyes', 'Go back to your default face', 'Stop dressing up'], does: 'Wears the face and chest you chose on the Face & chest page, and stops the day (a birthday, its mood, the time of year) from changing them.', replies: ['look_own'], expression: 'happy', chest: 'check' },
  { key: 'picture_show', title: 'Show a picture', group: 'The robot', examples: ['Show the logo', 'Show us the picture of the beach', 'Keep the logo on your face'], does: 'Puts a picture you uploaded on its round screen for half a minute, or until you touch it if you ask to keep it there.', replies: ['picture_show', 'picture_unknown', 'picture_none'], expression: 'happy', chest: 'sparkle', needs: 'A picture added on the Face & chest page' },
  { key: 'picture_hide', title: 'Take the picture away', group: 'The robot', examples: ['Take the logo away', 'Hide the picture'], does: 'Its eyes come back.', replies: ['picture_hide'], expression: 'happy', chest: 'off' },
  { key: 'count', title: 'Count', group: 'Fun', examples: ['Count to ten', 'Count down from five'], does: 'Counts on its face and chest, one number a second. Up to 99.', replies: ['count'], expression: 'excited', chest: 'off' },
  { key: 'breathe', title: 'Breathe with me', group: 'Focus', examples: ['Breathe with me', 'Help me calm down'], does: 'A minute of slow breathing: in while the circle on its face (and the square on its chest) grows, out while it shrinks.', replies: ['breathe'], expression: 'sleepy', chest: 'off' },
  { key: 'stopwatch_start', title: 'Start a stopwatch', group: 'Reminders & timers', examples: ['Start the stopwatch', 'Time me'], does: 'Starts counting up, ticking away on its face. A tap brings its eyes back and the stopwatch runs on; ask "how long has it been?" to see and hear it, or stop it for the time.', replies: ['stopwatch_start'], expression: 'excited', chest: 'timer' },
  { key: 'stopwatch_stop', title: 'Stop the stopwatch', group: 'Reminders & timers', examples: ['Stop the stopwatch', 'How long has it been?'], does: 'Says how long it ran and leaves the time on its face for a moment. "How long has it been?" lets it run on.', replies: ['stopwatch_stop', 'stopwatch_check', 'stopwatch_none'], expression: 'happy', chest: 'check' },
  { key: 'convert', title: 'Convert units', group: 'Everyday', examples: ['How many cups in a litre?', 'What\'s 72 Fahrenheit in Celsius?', 'Convert 5 miles to kilometres'], does: 'Lengths, weights, kitchen measures, speeds, times and temperatures.', replies: ['convert'], expression: 'thinking', chest: 'check' },
  { key: 'time_in', title: 'The time somewhere else', group: 'Everyday', examples: ['What time is it in Tokyo?', 'What\'s the time in New York?'], does: 'The time in about a hundred cities and countries, with a clock for that place on its face.', replies: ['time_in'], expression: 'happy', chest: 'off' },
  { key: 'moon', title: 'The moon', group: 'Everyday', examples: ['What\'s the moon doing?', 'Is it a full moon tonight?', 'When is the next full moon?'], does: 'Tonight\'s phase, drawn on its face and chest, and how long until it is full.', replies: ['moon'], expression: 'happy', chest: 'night' },
  { key: 'umbrella', title: 'What to wear', group: 'Everyday', examples: ['Do I need an umbrella?', 'Should I take a jacket?', 'What should I wear today?'], does: 'Looks at today\'s forecast and says what to take.', replies: ['wear', 'weather_off'], needs: 'weather', expression: 'thinking', chest: 'weather' },
  { key: 'spell', title: 'Spell a word', group: 'Everyday', examples: ['How do you spell necessary?', 'Spell rhythm'], does: 'Letter by letter, and the word scrolls across its chest.', replies: ['spell'], expression: 'thinking', chest: 'off' },
  { key: 'choose', title: 'Choose for me', group: 'Fun', examples: ['Choose between pizza and pasta', 'Pick tea, coffee or juice'], does: 'Picks one, fair and square.', replies: ['choose'], expression: 'wink', chest: 'sparkle' },
  { key: 'games', title: 'What can we play?', group: 'Fun', examples: ['Let\'s play a game', 'What games do you know?'], does: 'Says which games it knows and waits for you to pick one.', replies: ['games'], expression: 'excited', chest: 'sparkle' },
  { key: 'guess_start', title: 'Guess the number', group: 'Fun', examples: ['Let\'s play guess the number'], does: 'It thinks of a number from 1 to 100; you guess and it says higher or lower, with an arrow on its face and chest.', replies: ['guess_start', 'guess_higher', 'guess_lower', 'guess_right'], expression: 'excited', chest: 'sparkle' },
  { key: 'quiz_start', title: 'Quiz', group: 'Fun', examples: ['Quiz me', 'Quiz me on space', 'Ten questions about animals', 'Ask me a question'], does: 'A round of questions with a score at the end, on a topic if you name one (animals, science, space, geography, history, food, arts, sport, numbers, South Africa). With an AI set up, any subject works: "quiz me on Formula One". "Ask me a question" is just one. Say A, B or C, or the answer itself. "Stop" ends a round.', replies: ['quiz_ask', 'quiz_right', 'quiz_wrong', 'quiz_round', 'quiz_round_topic', 'quiz_round_right', 'quiz_round_wrong', 'quiz_next', 'quiz_done', 'quiz_done_all', 'quiz_best', 'quiz_topic_unknown', 'quiz_topic_failed'], expression: 'excited', chest: 'sparkle' },
  { key: 'quiz_topics', title: 'Quiz topics', group: 'Fun', examples: ['What can you quiz me on?'], does: 'Lists the quiz topics it knows by itself.', replies: ['quiz_topics'], expression: 'happy', chest: 'sparkle' },
  { key: 'quiz_score', title: 'Quiz score', group: 'Fun', examples: ['What\'s my quiz score?'], does: 'Today\'s score and your best round.', replies: ['quiz_score_today', 'quiz_score_best', 'quiz_score_none'], expression: 'happy', chest: 'star' },
  { key: 'twenty_guess', title: 'Twenty questions', group: 'Fun', examples: ['Let\'s play twenty questions', 'I\'m thinking of something'], does: 'You think of something (an animal, a thing in the house, a food, something outdoors) and it asks yes-or-no questions until it can guess. Answer yes, no or sometimes. If it loses it asks what it was, and remembers that for next time.', replies: ['twenty_guess_start', 'twenty_is_it', 'twenty_guessed', 'twenty_give_up', 'twenty_lost', 'twenty_learned', 'twenty_should_have', 'twenty_yes_no', 'twenty_half', 'twenty_late'], expression: 'thinking', chest: 'thinking' },
  { key: 'twenty_think', title: 'Twenty questions, the other way round', group: 'Fun', examples: ['You think of something', 'Think of something and I\'ll guess'], does: 'It thinks of something and you ask the yes-or-no questions: "Is it an animal?", "Can it fly?", "Is it a penguin?". Ask for a hint, or say "I give up".', replies: ['twenty_think_start', 'twenty_yes', 'twenty_no', 'twenty_sometimes', 'twenty_unsure', 'twenty_not_it', 'twenty_you_win', 'twenty_reveal', 'twenty_out', 'twenty_hint', 'twenty_no_hints', 'twenty_left', 'twenty_last'], expression: 'wink', chest: 'thinking' },
  { key: 'riddle', title: 'Riddles', group: 'Fun', examples: ['Tell me a riddle', 'I give up'], does: 'Asks a riddle and waits for your guess. "I give up" gets you the answer.', replies: ['riddle_ask', 'riddle_right', 'riddle_wrong', 'riddle_answer'], expression: 'wink', chest: 'thinking' },
  { key: 'story', title: 'A story, acted out', group: 'Fun', examples: ['Tell me a story', 'Tell me a bedtime story', 'Tell me a story about a dragon'], does: 'Tells a short story and acts it out: its face changes with every scene, its arms join in and its chest shows the rain, the stars or the rocket. Ask for a funny one, an adventure or a bedtime story, or for one about something. With an AI set up it makes up a new story about anything you name. Stop it with the talk button.', replies: ['story_intro', 'story_not_about', 'story_thinking', 'story_fallback'], expression: 'happy', chest: 'sparkle' },
  { key: 'story_continue', title: 'Carry on with the story', group: 'Fun', examples: ['Carry on', 'Finish the story'], does: 'Picks up a story (or a stretch) that was stopped, from the scene it had reached.', replies: ['story_resume', 'story_none'], expression: 'happy', chest: 'sparkle' },
  { key: 'story_list', title: 'Which stories?', group: 'Fun', examples: ['What stories do you know?'], does: 'Names a few of its stories; ask for one by what it is about.', replies: ['story_list'], expression: 'happy', chest: 'sparkle' },
  { key: 'birthday_add', title: 'Someone\'s birthday', group: 'Your day', examples: ['Sam\'s birthday is on the 3rd of March', 'When is Sam\'s birthday?'], does: 'Keeps it in its memory, and tells you a week before, the day before and on the day. Which of those, and for which dates, is up to you on the Memory page.', replies: ['birthday_add', 'birthday_bad'], expression: 'happy', chest: 'cake' },
  { key: 'dates_in', title: 'What happens in August?', group: 'Your day', examples: ['What happens in August?', 'Any birthdays coming up?', 'What\'s happening on the 14th of August?', 'Which birthdays do you know?'], does: 'Goes through its memory for that day, week or month: birthdays, anniversaries, plans. Your calendar and reminders for those days come with it.', replies: ['dates_in', 'dates_none'], expression: 'happy', chest: 'calendar' },
  { key: 'habit_new', title: 'Start a habit', group: 'Your day', examples: ['Ask me every day at six if I did my exercises', 'New habit: read for 20 minutes every weekday at nine pm'], does: 'Asks you about it on those days, and keeps count of how many in a row were a yes. The Today page shows them all.', replies: ['habit_new', 'habit_what', 'habit_ask'], expression: 'excited', chest: 'check' },
  { key: 'habit_done', title: 'Tick off a habit', group: 'Your day', examples: ['Yes, I did', 'I did my exercises', 'I didn\'t take my pills'], does: 'A yes or a no when it asks, or tell it yourself, at any time of the day. It cheers when you get to three, seven, fourteen or thirty in a row.', replies: ['habit_yes', 'habit_party', 'habit_no'], expression: 'happy', chest: 'check' },
  { key: 'habit_list', title: 'My habits', group: 'Your day', examples: ['How are my habits going?', 'What is my streak?'], does: 'Every habit with its streak, and what is still open today.', replies: ['habit_list', 'habit_none'], expression: 'happy', chest: 'star' },
  { key: 'habit_stop', title: 'Stop a habit', group: 'Your day', examples: ['Stop the exercises habit', 'Delete the reading habit'], does: 'No longer asks about it. Its streak goes too; on the Today page you can also put it on hold.', replies: ['habit_stop', 'habit_unknown'], expression: 'neutral', chest: 'check' },
  { key: 'headlines', title: 'What\'s in the news?', group: 'Your day', examples: ['What\'s in the news?', 'Read me the headlines'], does: 'The newest headlines from the sites you picked on Weather & calendar. They can be in your briefing too.', replies: ['headlines', 'headlines_none', 'headlines_failed'], expression: 'neutral', chest: 'speaking' },
  { key: 'water_add', title: 'Count your water', group: 'Your day', examples: ['I drank a glass of water', 'How much water have I had?'], does: 'Counts today\'s glasses: one on its face fills up, and the number is on its chest.', replies: ['water_add', 'water_count', 'water_goal'], expression: 'happy', chest: 'drop' },
  { key: 'countdown_pin', title: 'Pin a countdown', group: 'Your day', examples: ['Count down to Christmas', 'Count down to the 3rd of March', 'Stop the countdown'], does: 'Keeps the number of days to go where you can see it: on its chest now and then, and in the morning briefing.', replies: ['countdown_pin', 'countdown_off', 'days_until_unknown'], expression: 'excited', chest: 'calendar' },
  { key: 'music_play', title: 'Play music', group: 'Music', examples: ['Play music', 'Play my liked songs', 'Play Groove Salad', 'Play Dire Straits'], does: 'Spotify on your own speakers (liked songs, your playlists, anything it can find), or a radio station or your own files on the robot itself.', replies: ['music_play', 'music_play_here', 'music_error'], expression: 'happy', chest: 'music', gesture: 'dance' },
  { key: 'music_stop', title: 'Stop the music', group: 'Music', examples: ['Stop the music', 'Pause', 'Music off'], does: 'Pauses Spotify or stops the robot\'s own speaker. A tap on its head does the same.', replies: ['music_stop', 'music_none'], expression: 'neutral', chest: 'mute' },
  { key: 'music_resume', title: 'Carry on', group: 'Music', examples: ['Resume', 'Carry on playing', 'Unpause'], does: 'Picks the music up where it stopped.', replies: ['music_resume', 'music_error'], expression: 'happy', chest: 'music' },
  { key: 'music_next', title: 'Next song', group: 'Music', examples: ['Next song', 'Skip this one', 'Previous song'], does: 'The next song (or the one before), or the next radio station.', replies: ['music_next', 'music_none', 'music_error'], expression: 'happy', chest: 'music' },
  { key: 'music_what', title: 'What\'s playing?', group: 'Music', examples: ['What\'s playing?', 'What song is this?'], does: 'Says the song and who it is by, and scrolls it across its chest.', replies: ['music_what', 'music_none'], expression: 'thinking', chest: 'music' },
  { key: 'music_volume', title: 'Music louder or softer', group: 'Music', examples: ['Turn the music up', 'Turn the music down'], does: 'Changes Spotify\'s volume, or the robot\'s own when it is the one playing.', replies: ['music_volume', 'music_none'], expression: 'happy', chest: 'music' },
  { key: 'noise_play', title: 'Sleep and focus sounds', group: 'Music', examples: ['Play rain sounds', 'Play the sea for half an hour', 'Fan noise', 'White noise'], does: 'Rain, the sea, a fan or white noise on the robot\'s own speaker, until you stop it or for as long as you say. It goes on by itself after you ask something, and gets softer over the last half minute.', replies: ['noise_play', 'music_error'], expression: 'sleepy', chest: 'music' },
  { key: 'music_timer', title: 'Stop after a while', group: 'Music', examples: ['Stop in 30 minutes', 'Play some jazz for an hour', 'Turn the music off at eleven', 'When does the music stop?', 'Cancel the sleep timer'], does: 'Stops whatever is playing (sounds, radio, your files or Spotify) after the time you say.', replies: ['music_timer', 'music_timer_left', 'music_timer_off', 'music_timer_none', 'music_none'], expression: 'sleepy', chest: 'timer' },
  { key: 'sun', title: 'Sunrise and sunset', group: 'Your day', examples: ['When is sunset?', 'What time does the sun come up?', 'How long is the day today?'], does: 'Works it out from the place you set for the weather, and shows the sun on its path. No internet needed.', replies: ['sunrise', 'sunset', 'daylight', 'sun_unknown', 'sun_none'], expression: 'happy', chest: 'sun' },
  { key: 'days_until', title: 'How long until…', group: 'Your day', examples: ['How many days until Christmas?', 'How long until Friday?', 'How many days until the 3rd of March?'], does: 'Counts the days to a date, a weekday, a holiday or your birthday, and shows the number on its face and chest.', replies: ['days_until', 'days_until_today', 'days_until_unknown', 'birthday_unknown'], expression: 'thinking', chest: 'calendar' },
  { key: 'sum', title: 'Quick sums', group: 'Everyday', examples: ['What\'s 12 times 9?', 'What is 15 percent of 80?', 'What\'s 144 divided by 12?'], does: 'Plus, minus, times, divided by, percent and square roots, worked out on the spot.', replies: ['sum', 'sum_unknown'], expression: 'thinking', chest: 'scan' },
  { key: 'day_summary', title: 'How was my day?', group: 'Your day', examples: ['How was my day?', 'What did we do today?'], does: 'A short look back: reminders, timers, list items ticked off and how much you talked.', replies: ['day_summary', 'day_summary_quiet'], expression: 'happy', chest: 'check' },
  { key: 'home_do', title: 'Lights and other devices', group: 'Your home', examples: ['Turn on the kitchen lights', 'Dim the bedroom to 30 percent', 'Close the blinds', 'Set the heating to 21', 'Turn off all the lights except the bedroom'], does: 'Switches what is in Home Assistant, by its name or by its room. "The kitchen light" is every light in the kitchen, unless one is called exactly that. If several fit, it asks which one. "Turn it off", "a bit brighter" and "and the bedroom" carry on from there. You choose what it may use on the Smart home page.', replies: ['home_done', 'home_which', 'home_where', 'home_unknown', 'home_denied', 'home_plain', 'home_later', 'home_cant', 'home_failed'], expression: 'happy', chest: 'check', needs: 'Home Assistant' },
  { key: 'home_scene', title: 'Scenes and scripts', group: 'Your home', examples: ['Activate movie night', 'Turn on the movie night scene'], does: 'Starts a scene or a script you made in Home Assistant, by its name.', replies: ['home_scene'], expression: 'happy', chest: 'sparkle', needs: 'Home Assistant' },
  { key: 'home_ask', title: 'Is it on, open or locked?', group: 'Your home', examples: ['Is the garage door open?', 'Which lights are on?', 'Are any windows open?', 'What\'s the temperature in the bedroom?'], does: 'Looks it up at that moment. It can tell you about locks and doors that it isn\'t allowed to touch as well.', replies: ['home_answer'], expression: 'neutral', chest: 'speaking', needs: 'Home Assistant' },
  { key: 'announce', title: 'Tell another room', group: 'The robot', examples: ['Tell the kitchen that dinner is ready', 'Announce that we are leaving in ten minutes', 'Ask the study if they want tea'], does: 'The robots there say it out loud, each in the way its own sound settings allow. Name a room, a robot, or everyone. Good for one robot in each room; with a single robot there is nobody to tell.', replies: ['announce_sent', 'announce_shown', 'announce_held', 'announce_off', 'announce_nowhere', 'announce_alone', 'announcement', 'announcement_from'], expression: 'happy', chest: 'notification', gesture: 'wave', needs: 'A second robot' },
  { key: 'room_do', title: 'Look after a whole room', group: 'The robot', examples: ['Mute the kitchen', 'Dim the bedroom', 'Play some jazz in the lounge', 'Mute all the robots'], does: 'Mute, unmute, louder, quieter, dim, brighten, music on or off, sleep and wake up, for every robot in a room at once. Also with a number: "set the volume in the kitchen to forty".', replies: ['room_done', 'room_playing', 'room_off', 'room_nowhere'], expression: 'happy', chest: 'check', needs: 'A room for each robot (My robots)' },
  { key: 'room_which', title: 'Which room it is in', group: 'The robot', examples: ['Which room are you in?'], does: 'Says the room it was given.', replies: ['room_which', 'room_unknown'], expression: 'thinking', chest: 'speaking' },
  { key: 'room_set', title: 'Give it a room', group: 'The robot', examples: ['You are in the kitchen now', 'This is the bedroom'], does: 'Remembers the room it stands in, for "tell the kitchen" and "mute the bedroom". The same as picking one on its page.', replies: ['room_set'], expression: 'happy', chest: 'check' },
  { key: 'update_all', title: 'Update every robot', group: 'The robot', examples: ['Update all the robots'], does: 'Every robot that is behind fetches the newest version over Wi-Fi. One that is switched off does it when it is back.', replies: ['update_all', 'update_all_current'], expression: 'thinking', chest: 'wifi' },
  { key: 'banter', title: 'Chat with the other robot', group: 'Fun', examples: ['Talk to each other', 'Have a chat with the other robot', 'Talk to each other about the weather'], does: 'Two robots have a short, silly conversation, each in its own voice and character. With an AI set up it is a new one every time, about anything you name. A tap on either one ends it.', replies: ['banter_start', 'banter_alone', 'banter_busy', 'banter_muted'], expression: 'excited', chest: 'sparkle', needs: 'A second robot' },
]

/** Lines the robot says that aren't answers to a command. Personalities can word these too. */
export const situationReplies = [
  { key: 'didnt_catch', title: 'Didn\'t hear anything', does: 'The recording was silent or Whisper found no words.' },
  { key: 'brain_off', title: 'AI switched off', does: 'Someone asked a real question but the AI is set to "none".' },
  { key: 'error', title: 'AI failed', does: 'Claude or OpenAI didn\'t answer.' },
]

/** Names for the reply keys that aren't a command's main answer. */
export const replyTitles: Record<string, string> = {
  weather_off: 'Weather, no place set',
  timer_done: 'Timer goes off',
  timer_none: 'No timer running',
  repeat_none: 'Nothing to repeat',
  switch_unknown: 'Unknown personality',
}

/** Every reply key a personality file can have, in cheat-sheet order. */
export const allReplyKeys = [...new Set([...voiceCommands.flatMap((c) => c.replies), ...situationReplies.map((s) => s.key), ...Object.keys(defaultReplies)])]
/** The ones every built-in personality words itself; the rest fall back to plain lines (shared/replies.ts). */
export const replyKeys = allReplyKeys.filter((k) => !(k in defaultReplies))

/** Placeholders a reply line can use. */
export const replyPlaceholders: Record<string, string> = {
  name: 'the robot\'s name',
  owner: 'the owner\'s name (or the personality\'s word for them, like "boss"). In a shared room, a line that speaks to somebody always gets that word',
  greeting: 'good morning, good afternoon or good evening',
  time: 'the time, in words',
  a: 'the first answer to a quiz question',
  b: 'the second answer',
  c: 'the third answer',
  score: 'today\'s quiz score, like "three out of four"',
  tries: 'how many guesses it took',
  title: 'a story\'s title',
  topic: 'the quiz topic, like "space"',
  topics: 'the quiz topics it knows',
  total: 'how many focus rounds there are in all',
  hint: 'a hint in twenty questions, as a sentence',
  where: 'the speaker the music plays on, or the calendar an event is in',
  reason: 'why something could not be done, as a sentence',
  day: 'today or tomorrow',
  until: 'a time something ends, in words',
  date: 'the day and date, in words',
  weather: 'a sentence or two about the weather',
  duration: 'how long a new timer runs, or until the music stops',
  left: 'how long the timer has left',
  result: 'heads, tails or the dice number',
  down: 'the download speed, in words ("245 megabits")',
  up: 'the upload speed, in words',
  ping: 'the round trip to the test server ("12 milliseconds")',
  last: 'the robot\'s last answer',
  persona: 'the personality being switched to',
  personas: 'all personality names',
  commands: 'a few example commands',
  what: 'the thing to be reminded of, added or removed',
  when: 'the time, in words ("at half past three", "tomorrow at nine")',
  items: 'a spoken list of reminders, list items or notes',
  count: 'how many there are, in words ("two reminders")',
  list: 'which list ("shopping list")',
  events: 'calendar events, in a sentence',
  event: 'one calendar event and its time',
  missed: 'what was held back',
  percent: 'a volume or brightness, in words',
  temp: 'a temperature, in words',
  mine: 'what the robot played at rock paper scissors',
  mood: 'its mood right now ("cheerful", "a bit sleepy")',
  mode: 'how it is set to make sound ("talking normally", "muted")',
  days: 'how long it has been paired ("twelve days")',
  face: 'the face it is pulling ("surprised")',
  answer: 'the answer to a sum, in words',
  summary: 'what happened today, in a sentence or two',
  devices: 'the lights or other devices it is about, as you would say it ("the kitchen lights")',
  done: 'what came of it, as a sentence ("The kitchen lights are on.")',
  place: 'a room, a robot or everyone, as you would say it ("the kitchen")',
}

// --- numbers and times in words -----------------------------------------------------------------

const ones = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

export function numberWords(n: number): string {
  n = Math.round(n)
  if (n < 0) return `minus ${numberWords(-n)}`
  if (n < 20) return ones[n]!
  if (n < 100) return tens[Math.floor(n / 10)]! + (n % 10 ? `-${ones[n % 10]}` : '')
  if (n < 1000) return `${ones[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${numberWords(n % 100)}` : ''}`
  return String(n)
}

const ordinalWords: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }
export function ordinal(n: number): string {
  const words = numberWords(n)
  const parts = words.split('-')
  const last = parts.pop()!
  const ord = ordinalWords[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`)
  return [...parts, ord].join('-')
}

/** "twenty past three", "quarter to four", "three o'clock", "seven oh five". */
export function spokenTime(d: Date): string {
  const h24 = d.getHours()
  const m = d.getMinutes()
  const hourWord = (h: number) => {
    const h12 = h % 12 === 0 ? 12 : h % 12
    if (h % 24 === 0) return 'midnight'
    if (h % 24 === 12) return 'midday'
    return numberWords(h12)
  }
  const next = (h24 + 1) % 24
  if (m === 0) return h24 % 12 === 0 ? hourWord(h24) : `${hourWord(h24)} o'clock`
  if (m === 15) return `quarter past ${hourWord(h24)}`
  if (m === 30) return `half past ${hourWord(h24)}`
  if (m === 45) return `quarter to ${hourWord(next)}`
  if (m % 5 === 0) return m < 30 ? `${numberWords(m)} past ${hourWord(h24)}` : `${numberWords(60 - m)} to ${hourWord(next)}`
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return `${numberWords(h12)} ${m < 10 ? `oh ${numberWords(m)}` : numberWords(m)}`
}

/** "Saturday the twelfth of December". */
export function spokenDate(d: Date): string {
  const day = d.toLocaleDateString('en-GB', { weekday: 'long' })
  const month = d.toLocaleDateString('en-GB', { month: 'long' })
  return `${day} the ${ordinal(d.getDate())} of ${month}`
}

export function greetingFor(d: Date): string {
  const h = d.getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

/** "five minutes", "an hour and ten minutes", "thirty seconds". */
export function spokenDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const unit = (n: number, word: string) => (n === 1 ? `${word === 'hour' ? 'an' : 'a'} ${word}` : `${numberWords(n)} ${word}s`)
  const parts: string[] = []
  if (h && m === 30 && !sec) return `${unit(h, 'hour')} and a half`
  if (h) parts.push(unit(h, 'hour'))
  if (m) parts.push(unit(m, 'minute'))
  if (sec && h === 0 && (m < 5 || parts.length === 0)) parts.push(unit(sec, 'second'))
  if (!parts.length) return 'no time at all'
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

// --- understanding what was said ----------------------------------------------------------------

const wordNumbers: Record<string, number> = Object.fromEntries([
  ...ones.map((w, i) => [w, i] as const),
  ...tens.slice(2).map((w, i) => [w, (i + 2) * 10] as const),
  ['a', 1],
  ['an', 1],
  ['a couple of', 2],
  ['couple of', 2],
  ['a few', 3],
])

export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/-/g, ' ')
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t)
  if (t in wordNumbers) return wordNumbers[t]!
  const m = /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety) (one|two|three|four|five|six|seven|eight|nine)$/.exec(t)
  if (m) return wordNumbers[m[1]!]! + wordNumbers[m[2]!]!
  return null
}

const unitSeconds: Record<string, number> = { second: 1, sec: 1, minute: 60, min: 60, hour: 3600, hr: 3600 }

/** Seconds in "5 minutes", "an hour and a half", "half an hour", "1 hour 30 minutes". Null if it isn't a duration. */
export function parseDuration(text: string): number | null {
  let t = ` ${text.toLowerCase().replace(/[,]/g, ' ').replace(/\s+/g, ' ').trim()} `
  let total = 0
  let found = false
  t = t.replace(/ half an? hour /g, () => {
    total += 1800
    found = true
    return ' '
  })
  t = t.replace(/ (?:a )?quarter of an hour /g, () => {
    total += 900
    found = true
    return ' '
  })
  const re = /([\w.\- ]+?) (second|sec|minute|min|hour|hr)s?( and a half)?(?= |$)/g
  let consumed = t
  for (const m of t.matchAll(re)) {
    const words = m[1]!.trim().split(' ')
    // The number is the last one to three words before the unit ("twenty five", "a couple of").
    let n: number | null = null
    for (let take = Math.min(3, words.length); take >= 1 && n === null; take--) n = parseNumber(words.slice(-take).join(' '))
    if (n === null) continue
    const seconds = unitSeconds[m[2]!]!
    total += n * seconds + (m[3] ? seconds / 2 : 0)
    found = true
    consumed = consumed.replace(m[0], ' ')
  }
  if (/ and a half /.test(consumed) && found && total % 3600 === 0) total += 1800
  return found && total > 0 ? Math.round(total) : null
}

/** How many single-letter changes apart two words are (only ever asked about short ones). */
function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) row.push(Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)))
    prev = row
  }
  return prev[b.length]!
}

/** Lowercase, no punctuation, without "hey Pico" in front or "please" at the end. */
export function normalizeHeard(text: string, robotName = '', otherNames: string[] = [], stripTrailingName = true): string {
  let t = text
    .toLowerCase()
    .replace(/[’‘]/g, '\'')
    .replace(/[^\w\s'.-]/g, ' ')
    .replace(/(\D)\.|\.(\D|$)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
  const name = robotName.toLowerCase().trim()
  const names = [name, ...otherNames.map((n) => n.toLowerCase().trim())].map((n) => n.replace(/[^\w ]/g, '')).filter(Boolean)
  const lead = new RegExp(`^(?:(?:hey(?! there| again$)|hi(?! there| again$)|okay|ok|oi|so|um|uh|erm|right(?! i'?m off)|well|oh|${names.map((n) => `${n}|`).join('')}please|can you|could you|would you|will you|can you please|could you please)\\s+)+`)
  const stripped = t.replace(lead, '')
  if (stripped) t = stripped
  t = t.replace(/\s+(please|for me|now|right now|thanks|thank you|mate|buddy)$/, (all, _w, offset: number) => (offset > 0 ? '' : all)).trim()
  if (name && stripTrailingName) t = t.replace(new RegExp(`\\s+${name.replace(/[^\w ]/g, '')}$`), '').trim()
  return t
}

export interface CommandMatch {
  key: string
  /** For timers, do not disturb and focus: seconds. */
  seconds?: number
  /** For switch: the personality asked for (may be unknown, or "next"). For cancelling: "all", "next" or words to match. */
  target?: string
  /** A reminder's words, a timer's name, a list item, a note, an event's title. */
  text?: string
  /** For reminders, alarms and events: the time that was said (wall clock). */
  when?: SpokenWhen
  /** For changing the calendar: the day or time the event is on now. (`seconds` is by how much it moves.) */
  from?: SpokenWhen
  /** It asked something back ("which one?"), so the next few words answer that. */
  asked?: 'which' | 'when'
  /** For counting: "up" or "down". For sums: the answer. */
  result?: number
  /** Which list: "shopping", "todo", the id of one of somebody's own, or "new:" and the name of one to start. */
  list?: string
  /** A volume, a brightness, or the two ends of "a number between 1 and 10". */
  numbers?: number[]
  /** The days a question is about ("what happens in August?"). */
  dates?: AskedDates
  /** The part of its memory a question is about ("what do you know about my work?"). */
  topic?: Topic
  /** The rooms and robots it is about ("tell the kitchen", "mute everyone"). */
  places?: Place[]
  /** The devices in the house it is about ("turn off the kitchen lights"). */
  home?: HomeAsk
}

export const rules: [string, RegExp][] = [
  ['time', /^(what'?s the time|what is the time|what time is it|what time's it|the time|time|do you know the time|have you got the time|got the time|tell me the time|what's the time now)$/],
  ['date', /^(what'?s the date|what is the date|what'?s today'?s date|what is today'?s date|what'?s the date today|what day is it|what day is it today|what day is today|what'?s today|which day is it|today'?s date|tell me the date)$/],
  ['weather', /^((what'?s|what is|how'?s|how is) the weather( like)?( today| outside| now| out there)?|weather|the weather|weather report|(is it|will it|is it going to|it's going to) (rain|be cold|be hot|be sunny|be warm|snow)( today| later)?|how (hot|cold|warm) is it( outside| today)?|what'?s it like outside|(do i need|should i take|will i need) an umbrella( today)?)$/],
  ['timer_left', /^(how (long|much time)('?s| is)? (left|remaining|to go)( on the timer)?|how'?s the timer( doing)?|time left|how long to go|check the timer|timer status|how long until the timer( goes off)?)$/],
  ['volume_up', /^(louder|a bit louder|volume up|turn (it |the volume |yourself )?up|turn up (the |your )?volume|speak up|increase (the |your )?volume|(i )?can'?t hear you)( a bit)?$/],
  ['volume_down', /^(quieter|a bit quieter|softer|volume down|turn (it |the volume |yourself )?down|turn down (the |your )?volume|lower (the |your )?volume|decrease (the |your )?volume|not so loud|too loud|you'?re too loud)( a bit)?$/],
  ['sleep', /^(go to sleep|sleep|go to bed|good ?night|night night|nighty night|nap time|take a nap|time for bed|bed ?time|time to sleep)$/],
  ['stop', /^(stop|stop it|stop talking|never ?mind|cancel|be quiet|quiet|shush|sh+|hush|forget it|nothing|that'?s all|that'?s it|no thanks|silence|shut up)$/],
  ['false_wake', /^((sorry |no )?(that|it) (wasn'?t|was not) (me|for you|about you|meant for you)|(i|we) (wasn'?t|was not|weren'?t|were not) (talking|speaking) (to|with) you|(nobody|no one|no-one) (called|asked|was (talking|speaking) to|is (talking|speaking) to|said) (you|anything|your name)|(i|we) (didn'?t|did not) (call|ask|wake) you( up)?|(i|we) (didn'?t|did not) say your name|(that was|it was) a false alarm|wrong wake ?up)$/],
  ['repeat', /^(say (that|it) again|repeat( that| yourself| it)?|what did you (just )?say|pardon( me)?|come again|sorry what|what was that|say again)$/],
  ['help', /^(help|what can you do|what can i say|what can i ask( you)?|what commands (do you know|are there|can you do)|what do you know how to do|what are your commands)$/],
  ['joke', /^((tell me|say|do you know|got|have you got|know|give me|tell us) )?(a |another |any |one more )?(good |funny )?jokes?$|^(make me laugh|say something funny|tell me something funny|cheer me up)$/],
  ['coin', /^((flip|toss) (a|the|me a) coin|heads or tails|coin (flip|toss))$/],
  ['dice', /^((roll|throw) (a|the|me a|some) (dice|die)|dice roll|roll( the)? dice)$/],
  ['dance', /^(dance|do a (little )?dance|let'?s dance|show me (your|some) (moves|dance)|bust a move|dance for me|can you dance|do the robot)$/],
  ['show_off', /^(((do|start|play|run|perform|give us|let'?s see) (your|the|a) (little )?(show|demo|demonstration|routine|party (trick|piece)|thing))|show ?time|show off|(show|tell) (them|us|everyone|everybody|me|my (friends|colleagues|team)) what you can do|show off (for|to) (them|us|everyone|everybody|me|my (friends|colleagues|team))|(can|could|will) you (do|play|start) (your|the|a) (little )?(show|demo|routine)|do your stuff|strut your stuff|demo( mode)?)$/],
  ['hello', /^(hi|hello|hey|hiya|howdy|yo|hey there|hi there|hello there|good (morning|afternoon|evening|day)|morning|afternoon|evening|g'?day|hallo|howzit)$/],
  ['how_are_you', /^(how are you( doing| today| feeling)?|how'?s it going|how are things|you ok(ay)?|are you ok(ay)?|how do you feel|how'?re you|how you doing|what'?s up)$/],
  ['who_are_you', /^(who are you|what'?s your name|what is your name|introduce yourself|what are you|tell me about yourself)$/],
  ['talk_start', /^((let'?s|can we|could we|shall we|i want to|i'?d like to|i feel like|do you want to|want to|wanna) (just )?(talk|chat|have a (little |quick |proper |real )?(conversation|chat|talk)|(having )?a (conversation|chat))( with (you|me)| together| (for )?a (bit|while|little))*|have a (conversation|chat) with me|(talk|chat) (with|to) me|(start |enter |switch to |go into |turn on )?(the |a )?conversation( mode)?|(start|begin) (talking|chatting)( with me)?|keep listening( to me)?|(conversation|talk|chat) mode( on)?)$/],
  ['stop', /^((end|stop|leave|finish|exit|turn off) (the |this |our )?(conversation|chat)( mode)?|conversation mode off|stop listening( to me)?|that'?s all( for| for today| thanks| thank you)|(that'?s|that is) everything|(i'?m|we'?re) (done|finished)( (talking|chatting|here|for now))?|nothing (else|more)( thanks)?|no that'?s all)$/],
  ['thanks', /^(thank you|thanks|cheers|ta|thank you (very|so) much|thanks a lot|thanks a bunch|much appreciated|thank you kindly)$/],
  ['love', /^(i love you|love you|i like you|i love you too)$/],
  ['praise', /^(good (robot|boy|girl|job|bot|work)|well done|nice (one|work)|you'?re (the best|awesome|amazing|great|clever|smart|brilliant|so cute|cute)|clever (robot|boy|girl|bot)|you rock|great job)$/],
  ['weather_tomorrow', /^((what'?s|what is|how'?s|how is) (the weather|it)( going to be| gonna be| like| looking)* tomorrow|what'?s tomorrow'?s (weather|forecast)|tomorrow'?s (weather|forecast)|weather (for )?tomorrow|(will it|is it going to|is it gonna) (rain|be cold|be hot|be sunny|be warm|snow) tomorrow|(do i need|will i need) an umbrella tomorrow)$/],
  ['weather_week', /^((what'?s|what is|give me|tell me) the (weather )?forecast( for (the|this|the next) (week|weekend|few days))?|(the )?forecast|weather forecast|(what'?s|what is|how'?s) the weather (like )?(this week|for the week|for the next few days|at the weekend|this weekend)|weather this week)$/],
  ['timer_list', /^(what timers (are|do i have)( running| going| set)?|list (my |the )?timers|which timers are (running|on)|any timers( running)?)$/],
  ['remind_list', /^(what are my reminders|what reminders do i have|(do i have|have i got|are there) any reminders|list (my |the )?reminders|read (me )?(my |the )?reminders|my reminders|reminders|what do i (have|need) to remember( today)?|what have i got to do)$/],
  ['alarm_list', /^(what alarms do i have|what alarms are set|(do i have|have i got) (an alarm|any alarms)( set)?|is (my|the|an) alarm set|list (my |the )?alarms|when is my alarm)$/],
  ['snooze', /^(snooze|snooze (it|that)|(remind|tell|ask) me (again )?(later|in a bit|in a while)|not now|later|(five|ten|a few) more minutes|in a minute)$/],
  ['habit_list', /^((what|which) (are my habits|habits do i have|habits are left( today)?)|how (are|is) my (habits?|streaks?)( going| doing)?|how'?s my streak|what'?s my streak|what (are|is) my (habit )?streaks?|(list |read )?my habits|any habits( left)?( today)?)$/],
  ['headlines', /^((what'?s|what is|anything) (in|on) the news( today)?|(what are|read( me| out)?|give me|tell me|any) (the |today'?s |some )?(news )?headlines( today)?|(the |today'?s |news )?headlines|(read|tell|give) me the news|the news|what'?s the news( today)?)$/],
  ['agenda_today', /^(what'?s on( for)? today|what'?s on|what (do|have) i (have|got)( on| planned| scheduled)?( for)? today|what'?s (on )?(my|the) (calendar|schedule|agenda|diary)( (for )?today| look like)?|(what does|how does|how'?s|what'?s) my day (look|looking)( like)?|what'?s my day like|(my|the) (schedule|agenda|calendar)( for today)?|(do i have |have i got |are there )?any (meetings|appointments|events)( on)?( today)?|what'?s happening today|am i busy today)$/],
  ['agenda_tomorrow', /^(what'?s on( for)? tomorrow|what (do|have) i (have|got)( on| planned| scheduled)?( for)? tomorrow|what'?s (on )?(my|the) (calendar|schedule|agenda|diary) (for )?tomorrow|(what does|how does|how'?s|what'?s) tomorrow (look|looking)( like)?|(do i have |have i got |are there )?any (meetings|appointments|events)( on)? tomorrow|what'?s happening tomorrow|am i busy tomorrow)$/],
  ['next_event', /^(what'?s next|what'?s (my|the) next (meeting|appointment|event|thing)|when'?s (my|the) next (meeting|appointment|event)|when is (my|the) next (meeting|appointment|event)|what'?s coming up|what do i have next|next (meeting|appointment|event))$/],
  ['briefing', /^(brief me|(my |the |daily |morning )?briefing|give me (the|my|a) (rundown|briefing|summary|update)|what'?s the plan( for)?( today)?|how'?s my day looking|what'?s (the|my) day ahead( look like)?|the day ahead|run me through (my|the) day|start my day)$/],
  ['missed', /^(what did i miss|did i miss anything|catch me up|what'?s new|any(thing)? (news|messages|notifications|alerts)( for me)?|what did you want to (tell|say to) me|what were you going to say)$/],
  ['recall', /^(what do you remember|what did i (tell|ask) you to remember|what are my notes|read (me )?my notes|my notes|what have i told you|what do you know about me)$/],
  ['mute', /^(mute|mute yourself|go mute|go silent|sound off|(turn|switch) (the |your )?sound off|no (more )?(talking|sound|noise)|don'?t (talk|speak|make a sound)|stay (quiet|silent)|zip it|be silent)$/],
  ['unmute', /^(unmute|unmute yourself|sound on|(turn|switch) (the |your )?sound( back)? on|you can (talk|speak)( again| now)?|(talk|speak) again|talk to me( again)?|use your voice( again)?|you may speak)$/],
  ['mode_soft', /^((quiet|soft|whisper|hush) mode|keep it down|(speak|talk) (softly|quietly|more quietly|more softly)|use your inside voice|inside voice|whisper|be (a bit |a little )?quieter|(go|be) soft)$/],
  ['mode_visual', /^((silent|visual|visual only|no sound|show) mode|visual only|silent notifications|visual notifications( only)?|notifications (silent|on silent|visual|visual only)|show (me )?don'?t tell( me)?|only show me( things)?|no sound just show( me)?|just show me)$/],
  ['mode_status', /^(what mode are you in|which mode are you in|what'?s your (sound )?mode|are you (muted|on mute|on silent|on do not disturb|in (quiet|soft|silent|visual|normal) mode)|is (the |your )?sound (on|off))$/],
  ['mode_normal', /^((normal|loud|talking|chatty) mode|back to normal|go back to normal|be normal( again)?|(speak|talk) normally( again)?|(use your )?normal voice|you can disturb me( again| now)?|(stop|end|cancel|turn off|switch off) do not disturb|do not disturb off|i'?m (free|available|done)( now)?|i'?m back|(turn|switch) notifications( back)? on|(stop|end) (quiet|soft|silent|visual) mode)$/],
  ['brighter', /^(brighter|a bit brighter|too dark|it'?s too dark|(turn|put) (the |your )?(brightness|screen|light|lights) up|(turn|put) up (the |your )?(brightness|screen|light|lights)|(increase|raise) (the |your )?brightness|brightness up|more light|light up|i can'?t see you)$/],
  ['dimmer', /^(dimmer|darker|a bit (dimmer|darker)|too bright|it'?s too bright|you'?re too bright|dim( (the |your )?(screen|light|lights|face))?|dim yourself|(turn|put) (the |your )?(brightness|screen|light|lights) down|(turn|put) down (the |your )?(brightness|screen|light|lights)|(decrease|lower|reduce) (the |your )?brightness|brightness down|less light)$/],
  ['focus_stop', /^((stop|end|cancel|quit|finish) (the |my |this )?(focus|pomodoro|focus time|focusing)( session| mode| timer)?|i'?m done (focusing|working|concentrating)|(stop|end) focusing|focus (off|over))$/],
  ['fact', /^((tell|give) me (a|an|another|some|one more) ((fun|random|interesting|cool|weird) )?(fact|thing|trivia)|(a |another )?(fun |random )?fact|teach me something( new)?|tell me something( interesting| i don'?t know| new| cool)?|did you know|surprise me)$/],
  ['compliment', /^(compliment me|pay me a compliment|give me a compliment|say something nice( about me| to me)?|tell me something nice|i need a compliment|be nice to me|am i (doing ok(ay)?|doing well|a good person))$/],
  ['pep', /^(motivate me|(give me |i need )(a |some )?(pep talk|motivation|encouragement)|pep talk|encourage me|cheer me on|inspire me|i can'?t do (this|it)|i'?m (so )?(stuck|stressed|overwhelmed)|i don'?t feel like working|tell me i can do (it|this))$/],
  ['sing', /^(sing|sing( me| us)?( a| another)?( little)? (song|tune)|sing for me|sing something|can you sing|beep (me )?a (song|tune)|(play|hum)( me)? a (song|tune)|la la la)$/],
  ['insult', /^(bad (robot|bot|boy|girl)|(you'?re|you are) (so |such an? |a |an )?(stupid|useless|dumb|an idiot|idiot|annoying|rubbish|terrible|the worst|ugly|boring|bad|silly|no good|a bad robot)|stupid (robot|bot|thing)|i hate you|i don'?t like you|go away|you suck|dumb (robot|bot))$/],
  ['sorry', /^((i'?m |i am )?(so |really |very )?sorry( about that| for that)?|i didn'?t mean (it|that)|(please )?forgive me|my bad|i apologi[sz]e|i take (it|that) back|(let'?s |can we )?(be )?friends( again)?)$/],
  ['goodbye', /^(good ?bye|bye( bye)?|see you( later| soon| tomorrow| in a bit)?|i'?m (off|leaving|going out|heading out|going now)|catch you later|cheerio|ta ta|i'?ll be back( later| soon)?|back (later|soon))$/],
  ['stopwatch_start', /^((start|begin|run) (a |the |my )?stop ?watch|stop ?watch|time me|start timing( me)?|(start|begin) counting( up)?)$/],
  ['stopwatch_stop', /^((stop|end|pause|reset|check|read) (the |my |that )?stop ?watch|stop timing( me)?|how long (has it been|was that|did (that|it) take|have i been( going| at it)?)|what'?s my time|how'?s the stop ?watch( doing)?|what does the stop ?watch say)$/],
  ['breathe', /^(breathe( with me)?|(let'?s |help me )?(do )?(a |some )?(breathing|deep breathing)( exercises?)?|help me (calm down|relax|breathe)|calm me down|i'?m (anxious|nervous|panicking)|i need to (calm down|relax|breathe)|take a (deep )?breath( with me)?|(a )?minute of calm)$/],
  ['day_summary', /^(how was (my|our|the|your) day|how did (my day|today) go|what did (we|i|you) do today|what happened today|(sum|wrap) up (my|the|our) day|(give me )?(a |the |my )?(daily )?(recap|summary|wrap ?up)( of (the|my) day| of today)?|recap (my|the) day|how did we do today)$/],
  ['mood', /^(what mood are you in|what'?s your mood|how'?s your mood|how do you feel|how are you feeling|are you (happy|sad|bored|lonely|tired|sleepy)|what are you feeling)$/],
  ['presence', /^((can you )?(see|sense|detect|notice) (me|us|anyone|anybody|someone|somebody)|do you (see|notice) (me|us|anyone|anybody)|is (anyone|anybody|someone|somebody) (there|here|home|around|in the room)|am i (there|here)|do you know i'?m here)$/],
  ['guard_start', /^(guard (my |the |this )?(desk|room|stuff|things|place|office)|stand guard|keep (a )?watch|(go on|be on|on) guard|watch (my |the )(desk|stuff|things|room)|guard mode( on)?|keep an eye on (my |the )?(desk|stuff|things|room))$/],
  ['guard_stop', /^(stop guarding|stand down|at ease|guard (mode )?off|(stop|end) (the |your )?(guard|watch|guard mode)|you can stop (guarding|watching)|(did|has) (anyone|anybody|someone|somebody) (come|came|been|stop|stopped) (by|here|past)|was (anyone|anybody|someone|somebody) (here|at my desk))$/],
  ['lamp_on', /^((lamp|night ?light|torch|flashlight) on|(turn|switch|put) (on )?(the |your )?(lamp|night ?light|torch|light)( on)?|be (a|my) (lamp|night ?light|torch)|light (up )?your chest|i need (some |a )?light|give me (some |a )?light)$/],
  ['lamp_off', /^((lamp|night ?light|torch|flashlight) off|(turn|switch|put) (off )?(the |your )?(lamp|night ?light|torch|light)( off)?|(stop|no more) (the |being a )?(lamp|night ?light|torch))$/],
  ['stats', /^(how much (have|did) we (talked|talk|chatted|chat)( today)?|(give me|tell me|what are|show me) (your |my |our |the )?(stats|statistics|numbers)|(stats|statistics)|how (many times|often) (have|did) (we|i) (talked|talk|spoken|speak)( today| to you)?|how long have i been (here|sitting|at my desk)( today)?|what'?s (my|our) streak)$/],
  ['health', /^((run|do) (a |your )?(check[ -]?up|self check|diagnostics?|health check|system check)|(check[ -]?up|diagnostics?|self check|status report)|are you (ok(ay)?|alright|healthy|working (properly|ok(ay)?|fine))|how'?s your (wi[ -]?fi|signal|memory|health|connection)|how is your (wi[ -]?fi|signal|memory|health|connection)|(is|any)(thing)? (something )?wrong with you|how long have you been (on|up|running|awake))$/],
  ['version', /^(are you up to date|what version are you( running| on)?|which version are you( running| on)?|what'?s your (version|firmware|software)( version)?|(is there|do you have) (an |a new )?update( for you| available)?|do you need (an |to )?update|what firmware are you (on|running)|(what|which) (version|release) of (the |your )?(firmware|software|program|code) (are you|do you|have you got|is (this|that|it))( (running|run|on|using|use|have|got))?( on)?( (right now|now|currently|at the moment|today))?|(what|which) (version|firmware|software)( version)? (are|do) you (currently )?(running|run|using|use|have|on)( on)?( (right now|now|currently|at the moment|today))?|(tell me|show me|what is) (your|the) (current )?(firmware|software)( version)?( number)?|(tell me|show me|what is|what'?s) (your|the) (current )?version( number)?( of (your|the) (firmware|software))?|(what|which) (firmware |software )?version is (this|your firmware|your software))$/],
  ['portal', /^((what'?s|what is|tell me|show me|where'?s|where is) (the |your )?(address (of|for) (the |your )?(portal|server|settings page|web page)|(portal|server|settings page|web page)('?s)?( ip)?( address| url)?)|where (do|can) i (find|open|change) (the |your )?(portal|settings))$/],
  ['address', /^((what'?s|what is|tell me|show me|do you know) (your|the robot'?s) (current )?((i\.? ?p\.?|network|own) )?address|(what'?s|what is|tell me|show me|do you know) (your|the robot'?s) (current )?i\.? ?p\.?( number)?|(your )?i\.? ?p\.? address|what i\.? ?p\.?( address)? (do you have|are you (on|using)|have you got))( (right now|now|currently|at the moment))?$/],
  ['network', /^((what|which) (wi[ -]?fi|network|wi[ -]?fi network)( network)? (are you|do you|is (this|that))( (on|using|use|connected to|have))?|(what'?s|what is|tell me|show me) (the name of )?your (wi[ -]?fi|network)( name| network)?|what (are you|is it) connected to)( (right now|now|currently|at the moment))?$/],
  ['speedtest', /^((run|do|start|give me|let'?s do|can you (run|do)) (a|an|the|another) ((internet|network|wi-?fi|broadband|connection) )?speed ?test|speed ?test|(test|check|measure) (the|my|our) ((internet|network|wi-?fi|broadband|connection)( speed)?|speed)|how fast is (the|my|our) (internet|network|wi-?fi|broadband|connection|line)|how'?s (the|my|our) (internet|wi-?fi) speed|what'?s (the|my|our) (internet|network|wi-?fi|download) speed)( (please|now|again))?$/],
  ['update_self', /^(update yourself|(install|get|fetch|do|run|start) (the |your |an )?(new |latest )?(update|firmware|version)|update (your )?(firmware|software|program)|go update( yourself)?|upgrade yourself)$/],
  ['days_together', /^(how old are you|how long have (we known each other|you been (here|on my desk|with me|alive))|when (were you born|is your birthday|'?s your birthday)|how many days have (we|you) been (together|here)|how long have we been (friends|together))$/],
  // More ways of saying the same things, from the test phrases (tests/phrases.ts).
  ['time', /^(what time it is|what the time is|(do you )?know the time|time check|what time have you got|what time do you make it)$/],
  ['date', /^(what the date is|what date is it|what date it is|what'?s the day today|what is the day today|what day of the week is it)$/],
  ['weather', /^((what'?s|how'?s|what is|how is) the weather (doing|looking)|is it (gonna|going to) (rain|snow|be cold|be hot|be sunny|be warm|be windy|be nice)( today| later| this afternoon| tonight)?|what'?s it like out|is it (raining|snowing|cold|hot|warm|sunny|windy|wet|nice|freezing|chilly)( out| outside| today| right now| out there)*|what'?s the temp(erature)?( outside| today| right now| like)?|how many degrees is it( outside)?|how (hot|cold|warm) (is it going to|will it|does it|is it gonna) (get|be)( today| later| outside)?|what'?s it doing outside|how'?s it looking outside|what'?s the weather report)$/],
  ['weather_tomorrow', /^(what will the weather be( like)? tomorrow|what'?s the weather (going to|gonna) be( like)? tomorrow|how'?s tomorrow looking( weather[ -]?wise)?|what'?s tomorrow (looking|going to be) like|tomorrow'?s weather report|is it (raining|cold|hot|warm|sunny) tomorrow|what'?s it (going to|gonna) be like tomorrow)$/],
  ['weather_week', /^((what'?s|what is|how'?s) the weather (going to|gonna) be( like)? (this week|this weekend|at the weekend|for the weekend|for the week|over the next few days)|what will the weather be( like)? (this week|this weekend|at the weekend)|how'?s the (week|weekend) looking( weather[ -]?wise)?|(what'?s )?the weather (for|over) the (week|weekend|next few days)|weekend weather)$/],
  ['timer_left', /^(how much longer( on the timer| is left| have i got| to go)?|how long have i got( left)?|how'?s (my|the) timer( doing| going)?|is (the|my) timer (still )?(going|running|on)|is there a timer (going|running|on|set))$/],
  ['remind_list', /^(what (have|did) i (asked|ask|told|tell) you to remind me (about|of)|what are you (going to remind|reminding) me (about|of)|what reminders have i got|show me my reminders|any reminders( for me| today)?)$/],
  ['agenda_today', /^((is there |do i have |have i got |i have )?anything (in|on) (my|the) (calendar|diary|schedule|agenda)( (for )?today)?|(do i have|have i got|is there) anything on( today)?|anything on today|what'?s today looking like|what'?s in (my|the) (calendar|diary)( (for )?today)?|what am i doing today)$/],
  ['agenda_tomorrow', /^((is there |do i have |have i got )?anything (in|on) (my|the) (calendar|diary|schedule|agenda) (for )?tomorrow|(do i have|have i got|is there) anything on tomorrow|anything on tomorrow|what'?s tomorrow looking like|what'?s in (my|the) (calendar|diary) (for )?tomorrow|what am i doing tomorrow)$/],
  ['briefing', /^(give me (the|my|a) (morning|daily|day'?s) (rundown|briefing|summary|update)|(the |my )?morning (rundown|update|report)|what do i need to know( today)?|what have i got to know today)$/],
  ['stop', /^(that'?s enough|enough|that'?ll do|that will do|okay that'?s enough|you can stop( now)?|stop now|leave it|drop it|skip it)$/],
  ['volume_up', /^(make (it|yourself|your voice) louder|(turn|put) (it|yourself|the volume|your volume) up( a (bit|notch|little|touch|tad))?|(a )?(bit|little|touch|notch) louder|speak (louder|up a bit)|i can (hardly|barely) hear you|you'?re (too|very|a bit|so) quiet)$/],
  ['volume_down', /^(make (it|yourself|your voice) (quieter|softer|less loud)|(turn|put) (it|yourself|the volume|your volume) down( a (bit|notch|little|touch|tad))?|(a )?(bit|little|touch|notch) quieter|you'?re (a bit|a little|very|so|way too|rather) loud|that'?s (too|very|a bit) loud|not so loud please|pipe down)$/],
  ['dimmer', /^(make (it|yourself|the screen|your screen|your face) (dimmer|darker|less bright)|(your|the) (screen|face|light|chest) is (too|very|so|a bit) bright|(that'?s|you'?re) (very|so|a bit|way too) bright|dim down( a (bit|little))?|dim (it|yourself) down( a (bit|little))?|(a )?(bit|little) (dimmer|darker)|tone it down)$/],
  ['brighter', /^(make (it|yourself|the screen|your screen|your face) (brighter|lighter)|(your|the) (screen|face|light|chest) is (too|very|so|a bit) (dark|dim)|(that'?s|you'?re) (very|so|a bit|way too) (dark|dim)|(a )?(bit|little) brighter|brighten up|light yourself up)$/],
  ['repeat', /^(one more time|once more|sorry what did you say|what was that again|i didn'?t (catch|hear|get) that|i missed that|could you repeat that|can you repeat that|say that (one more time|once more)|huh|eh|what)$/],
  ['help', /^(what can i (say|ask) (to )?you|what (sort|kind) of things can (i|you) (ask|say|do)( you)?|what (else )?can i ask you|what are you (able to|good at)( do)?|what do you do|show me what you can do|what (are|were) the commands( again)?|how do you work|what'?s your job)$/],
  ['joke', /^(tell me another( one)?|another joke|one more joke|(do you )?know any (good |funny )?jokes|make me (smile|giggle)|i need a laugh|got any jokes|have you got any jokes)$/],
  ['hello', /^(hi there|hey there|hello there|hello again|hi again|hey again|heya|hello hello|good day to you|top of the morning|greetings|sup|wassup|what'?s up)$/],
  ['how_are_you', /^(you alright|you all right|are you alright|are you all right|alright|how (are|have) you (been|keeping|holding up)|how'?s (life|things|everything|your day)( going)?|how are you doing today|how do you do|you good|are you good|how was your (day|night))$/],
  ['who_are_you', /^(what'?s your name again|what (are|were) you called( again)?|what do (i|they) call you|who am i (talking|speaking) to|remind me (of )?your name)$/],
  ['praise', /^(you'?re (a |such a |a very |a really )?(clever|good|smart|lovely|cute|nice|great|brilliant|funny|sweet|wonderful|helpful|cool)( little)? (robot|bot|thing|boy|girl|one|guy|fellow|friend)|(what a )?(clever|good|smart|lovely|cute|brilliant) (little )?(robot|bot|thing)|you'?re (so )?(funny|helpful|sweet|kind|cool|adorable|lovely)|i like you|good one|nice one|that was (good|great|funny|helpful|brilliant)|(that'?s )?(perfect|brilliant|excellent|lovely)|you did (well|good|great))$/],
  ['goodbye', /^(i'?m (heading|going) (off|home|out now)|right i'?m off|okay i'?m off|i have to go|i'?ve got to go|got to go|gotta go|talk (to you )?later|laters?|until (next time|tomorrow|later)|farewell|have a good (day|night|one|evening))$/],
  ['thanks', /^(thanks (very|so) much|thank you (pico )?that'?s (great|perfect|all)|that'?s great thanks|great thanks|perfect thanks|lovely thanks|okay thanks|ok thanks|thanks for that|thank you for that|nice thanks|cheers for that)$/],
  ['mood', /^(are you (alright|feeling ok(ay)?|in a good mood|in a bad mood|grumpy|cross|excited)|how are you feeling today|what'?s the mood)$/],
  ['mode_normal', /^(you can (talk|speak|make noise|chat) (again|now)|i'?m not busy (any ?more|now)|okay you can talk|disturb me again)$/],
  ['music_stop', /^(stop (it|that) playing|that'?s enough music|no more music|turn (that|it) off|switch (that|it) off|silence the music)$/],
  ['sleep', /^(off to bed|i'?m going to (bed|sleep)|i'?m off to bed|sleep (well|tight)|sweet dreams|lights out|you can (go to )?sleep( now)?|have a (nap|sleep|rest)|rest now|shut ?down for the night)$/],
  ['update_all', /^(update|upgrade) (all|every|everyone|everybody)( of)?( the| my| our)?( other)?( robots?| bots?)?$/],
]

export const numberIn = (said: string): number | null => {
  const t = said.replace(/ ?(percent|per cent|%)$/, '').trim()
  if (/^\d+$/.test(t)) return Number(t)
  if (t === 'a hundred' || t === 'one hundred' || t === 'hundred' || t === 'max' || t === 'full') return 100
  if (t === 'half') return 50
  return parseNumber(t)
}
/** "milk, eggs and bread" as three things. */
export const splitItems = (said: string): string[] =>
  said
    .replace(/^(some|a|an|the) /, '')
    .split(/,| and (?=\w)/)
    .map((x) => x.trim().replace(/^(some|a|an|the) /, ''))
    .filter(Boolean)

/** The kinds of sentence that carry their own details (a time, a name, a number). Checked before the fixed phrases. */
/** Words for a face, as people say them, and the expression each one means. */
export const faceNames: Record<string, string> = {
  neutral: 'neutral', normal: 'neutral', calm: 'neutral', happy: 'happy', glad: 'happy', cheerful: 'happy', smiley: 'happy', smiling: 'happy', sad: 'sad', unhappy: 'sad', upset: 'sad', angry: 'angry', cross: 'angry', mad: 'angry', grumpy: 'angry', annoyed: 'angry', furious: 'angry',
  surprised: 'surprised', shocked: 'surprised', amazed: 'surprised', sleepy: 'sleepy', tired: 'sleepy', thinking: 'thinking', thoughtful: 'thinking', love: 'love', loving: 'love', 'in love': 'love', lovey: 'love', wink: 'wink', winking: 'wink', winky: 'wink', cheeky: 'wink',
  excited: 'excited', thrilled: 'excited', confused: 'confused', puzzled: 'confused', dizzy: 'dizzy', shy: 'shy', bashful: 'shy', embarrassed: 'shy', bored: 'bored', scared: 'scared', frightened: 'scared', afraid: 'scared', spooked: 'scared', listening: 'listening',
}
const faceWords = Object.keys(faceNames).filter((w) => !['normal', 'calm', 'neutral', 'love', 'wink', 'listening', 'thinking'].includes(w)).join('|')

const fixedDays: Record<string, [number, number]> = {
  christmas: [12, 25], 'christmas day': [12, 25], xmas: [12, 25], 'christmas eve': [12, 24], 'boxing day': [12, 26], 'new year': [1, 1], 'new years': [1, 1], 'new year\'s': [1, 1], 'new years day': [1, 1], 'new year\'s day': [1, 1], 'the new year': [1, 1],
  'new years eve': [12, 31], 'new year\'s eve': [12, 31], halloween: [10, 31], 'valentines day': [2, 14], 'valentine\'s day': [2, 14], valentines: [2, 14], 'valentine\'s': [2, 14], 'april fools': [4, 1], 'april fools day': [4, 1], 'april fool\'s day': [4, 1],
}
const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

/** The next time a month and day come round (today counts), at midnight. */
export function nextDate(month: number, day: number, now: Date): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const d = new Date(now.getFullYear(), month - 1, day)
  if (d < today) d.setFullYear(d.getFullYear() + 1)
  return d
}

/** The day a few words name: a holiday, "the weekend", a weekday, "the 3rd of March", "tomorrow". */
export function dayOf(said: string, now: Date, strict = false): SpokenWhen | null {
  const t = said.replace(/^(?:the |next )/, '').trim()
  const fixed = fixedDays[said] ?? fixedDays[t]
  const make = (at: Date): SpokenWhen => ({ at, repeat: '', rest: '', assumedTime: true })
  if (fixed) return make(nextDate(fixed[0], fixed[1], now))
  if (/^(?:the )?weekend$/.test(said)) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7))
    return make(d)
  }
  // "the 3rd of march", "march 3rd", "3 march"
  const date = /^(?:the )?(\d{1,2})(?:st|nd|rd|th)?(?: of)? ([a-z]+)$/.exec(said) ?? /^([a-z]+) (?:the )?(\d{1,2})(?:st|nd|rd|th)?$/.exec(said)
  if (date) {
    const dayFirst = /^\d/.test(date[1]!)
    const month = monthNames.findIndex((n) => n === (dayFirst ? date[2] : date[1]) || n.slice(0, 3) === (dayFirst ? date[2] : date[1]))
    const day = Number(dayFirst ? date[1] : date[2])
    if (month >= 0 && day >= 1 && day <= 31) return make(nextDate(month + 1, day, now))
  }
  if (strict) return null
  const when = parseWhen(/^(?:on|at|in|tomorrow|today|tonight|this|next)\b/.test(said) ? said : `on ${said}`, now)
  return when && !when.rest ? when : null
}

const sumNumber = (said: string): number | null => {
  const t = said.trim().replace(/^(?:a |an )(?=hundred|thousand)/, 'one ').replace(/,/g, '')
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t)
  const big = /^(.+?) (hundred|thousand)(?: (?:and )?(.+))?$/.exec(t)
  if (big) {
    const head = parseNumber(big[1]!)
    const tail = big[3] ? sumNumber(big[3]) : 0
    return head === null || tail === null ? null : head * (big[2] === 'hundred' ? 100 : 1000) + tail
  }
  if (t === 'a' || t === 'an' || t.startsWith('a couple') || t === 'a few') return null
  return parseNumber(t)
}

/** The answer to a spoken sum ("twelve times nine", "15 percent of 80"), or null when it isn't one. */
export function trySum(heard: string): number | null {
  const asked = /^(?:what'?s|what is|whats|calculate|work out|how much is|what does|tell me|do you know(?: what)?) /.test(heard)
  const t = heard.replace(/^(?:what'?s|what is|whats|calculate|work out|how much is|what does|tell me|do you know(?: what)?) /, '').replace(/ (?:equal|equals|make|makes|come to)$/, '').replace(/^the (?=square)/, '')
  let m = /^(?:the )?square root of (.+)$/.exec(t)
  if (m) {
    const a = sumNumber(m[1]!)
    return a === null || a < 0 ? null : Math.sqrt(a)
  }
  m = /^(.+) (squared|cubed)$/.exec(t)
  if (m) {
    const a = sumNumber(m[1]!)
    return a === null ? null : a ** (m[2] === 'squared' ? 2 : 3)
  }
  m = /^(half|double|twice|a third|a quarter)(?: of)? (.+)$/.exec(t)
  if (m && (asked || /\d/.test(m[2]!))) {
    const a = sumNumber(m[2]!)
    return a === null ? null : a * { half: 0.5, double: 2, twice: 2, 'a third': 1 / 3, 'a quarter': 0.25 }[m[1]!]!
  }
  m = /^(.+?) ?(percent of|per cent of|% of|plus|add|added to|\+|minus|take away|subtract|less|-|times|multiplied by|x|\*|divided by|over|\/|to the power of) ?(.+)$/.exec(t)
  if (!m) {
    // "What's five and five?"
    const and = asked ? /^(.+) and (.+)$/.exec(t) : null
    const x = and ? sumNumber(and[1]!) : null
    const y = and ? sumNumber(and[2]!) : null
    return x !== null && y !== null && !/hundred|thousand/.test(and![1]!) ? x + y : null
  }
  const a = sumNumber(m[1]!)
  const b = sumNumber(m[3]!)
  if (a === null || b === null) return null
  // "one over two" is a sum; "three times" on its own isn't, and neither is small talk with a stray "x".
  if (!asked && !/\d/.test(t) && !/^(plus|minus|times|divided by|percent of)$/.test(m[2]!)) return null
  switch (m[2]) {
    case 'percent of': case 'per cent of': case '% of': return (a / 100) * b
    case 'plus': case 'add': case 'added to': case '+': return a + b
    case 'minus': case 'take away': case 'subtract': case 'less': case '-': return a - b
    case 'times': case 'multiplied by': case 'x': case '*': return a * b
    case 'to the power of': return Math.abs(b) <= 20 ? a ** b : null
    default: return b === 0 ? Infinity : a / b
  }
}

/** Things of the owner's that a sentence can name. */
export interface Known {
  /** The lists they made themselves. */
  lists?: ListName[]
  /** What the events in their calendar are called. */
  events?: string[]
  /** The rooms and the other robots, for "tell the kitchen". */
  places?: Places
  /** The lights and other devices in the house, when Home Assistant is connected. */
  home?: KnownHome
}

function matchStructured(t: string, full: string, now: Date, personalityNames: string[], known: Known): CommandMatch | null {
  // "What happens in August?", "any birthdays coming up?"
  const dates = askedDates(t, now)
  if (dates) return { key: 'dates_in', dates }
  const asks = /^(?:tell me )?(?:what|everything|all) (?:do )?you (?:know|remember|have) (?:about|of|on) (?:me and )?(my .+|what i (?:like|love|hate|prefer))$/.exec(t)
  const topic = asks && topicAsked(asks[1]!)
  if (topic && /^(?:my (?:family|friends|family and friends|pets|work|job|career|office|house|home|plans|events|appointments|likes|likes and dislikes|preferences|personal preferences|tastes?|favou?rites|favou?rite things)|what i \w+)$/.test(asks[1]!)) return { key: 'recall', topic }
  let m: RegExpExecArray | null

  // "Remind me to call the bank when I'm back": kept until the presence sensor sees you again.
  m = /^(?:when|once|as soon as|next time) i(?:'?m| am| get| come)(?: back| in| here)(?: (?:at|to) my desk)?(?: (?:please )?remind me)? (?:to |that |about )(.+)$/.exec(t)
    ?? /^(?:remind me|don'?t let me forget) (?:to |that |about )?(.+?) (?:when|once|as soon as|next time) i(?:'?m| am| get| come)(?: back| in| here)(?: (?:at|to) my desk)?$/.exec(t)
  if (m) return { key: 'remind_back', text: m[1]!.trim() }

  // Reminders: "remind me to call mum at three", "remind me in ten minutes" (that one is a timer).
  m = /^(?:remind me|set (?:me )?a reminder|add a reminder|make a reminder|create a reminder|reminder|don'?t let me forget|do not let me forget|make sure i remember|i need (?:a reminder|reminding)|i (?:need|have|want|ought|must) (?:to )?remember|i mustn'?t forget|i must not forget|help me (?:to )?remember|give me a (?:nudge|reminder|shout))(?: (.+))?$/.exec(t)
  if (m && !/^(?:again )?(?:later|in a bit|in a while)$/.test(m[1] ?? '')) {
    const said = (m[1] ?? '').replace(/^(?:to |that |about |for )/, '')
    const when = said ? parseWhen(said, now) : null
    const text = (when ? when.rest : said).replace(/^(?:to |that |about |for |i (?:have|need) to )/, '').trim()
    if (when && !text && !when.repeat && when.at.getTime() - now.getTime() <= 24 * 3600_000 && /\bin\b/.test(said)) return { key: 'timer_set', seconds: Math.round((when.at.getTime() - now.getTime()) / 1000) }
    return { key: 'remind_set', text, when: when ?? undefined }
  }
  m = /^(?:cancel|delete|remove|clear|forget|stop|drop|scrap|get rid of|lose|bin) (all |every |each )?(?:of )?(?:my |the |that |those |this )?(?:next |last )?reminders?(?: (?:about|to|for|that says?|called) (.+))?$/.exec(t)
  if (m) return { key: 'remind_cancel', target: m[1] || /reminders$/.test(t) ? 'all' : m[2] ?? 'next' }
  // "Get rid of the oven reminder".
  m = /^(?:cancel|delete|remove|clear|forget|stop|drop|scrap|get rid of|lose|bin) (?:my |the |that )?(.+?) reminder$/.exec(t)
  if (m && m[1]!.split(' ').length <= 5) return { key: 'remind_cancel', target: m[1]! }

  // Alarms: "set an alarm for seven", "wake me up at half past six".
  m = /^(?:set |make |put on |add |create )?(?:an? |the |my )?alarm (?:for |at |on |every |each |tomorrow|today|tonight|in )(.*)$/.exec(t) ?? /^wake me(?: up)? (.+)$/.exec(t) ?? /^i (?:need|have|want|ought|must)(?: to)? (?:be|get|wake) up ((?:at|by|around) .+)$/.exec(t)
  if (m) {
    const said = /^wake me|^i /.test(t) ? m[1]!.replace(/^(?:by|around) /, 'at ') : t.replace(/^(?:set |make |put on |add |create )?(?:an? |the |my )?alarm (?:for )?/, '')
    const when = parseWhen(/^(?:at|in|on|every|each|tomorrow|today|tonight|this|next)\b/.test(said) ? said : `at ${said}`, now)
    if (when) return { key: 'alarm_set', when, text: when.rest.replace(/^(?:called|named|labell?ed|for|to) /, '') }
  }
  m = /^(?:cancel|delete|remove|clear|stop|turn off|switch off|kill|get rid of) (all |every )?(?:of )?(?:my |the |that )?(?:next )?alarms?$/.exec(t) ?? /^(?:turn|switch) (all |every )?(?:of )?(?:my |the |that )?alarms? off$/.exec(t)
  if (m) return { key: 'alarm_cancel', target: m[1] || /alarms$/.test(t) ? 'all' : 'next' }

  // A sleep timer stops the music; it isn't a timer that rings.
  if (/\b(?:sleep|music|sound) timer\b/.test(t)) {
    const stop = matchSounds(t, now)
    if (stop) return stop
  }

  // Timers: "set a timer for five minutes", "a pasta timer for ten minutes", "ten minute timer for the eggs".
  m = /^(?:cancel|stop|delete|clear|kill|turn off|end|remove) (all |every )?(?:of )?(?:the |my |that )?(?:(.+?) )?timers?$/.exec(t)
  if (m) return { key: 'timer_cancel', target: m[1] || /timers$/.test(t) ? 'all' : m[2] ?? 'next' }
  const timer =
    /^(?:set |start |make |put on |give me |i need )?(?:a |an |the |another )?(?:(?!\d)([a-z' ]+?) )?(?:timer|countdown) (?:for|of|on) (.+)$/.exec(t) ??
    /^(?:set |start |make |put on |give me |i need )?(?:a |an |the |another )?()(.+?) (?:timer|countdown)$/.exec(t) ??
    /^(?:set |start |make |put on |put |give me |i need )?(?:a |an |the |another )?()(.+? (?:seconds?|minutes?|hours?)) (?:timer|countdown) (?:on )?((?:for|called|named) .+)$/.exec(t) ??
    /^(?:put|stick) (?:a |the )?()timer on (?:for )?(.+)$/.exec(t)
  // "Five minutes on the clock", "give me ten minutes", "time thirty seconds".
  m = /^(.+?) on the (?:clock|timer)$/.exec(t) ?? /^(?:give me|time|count|i need|start|(?:set |start )?(?:a |the )?timer) (.+)$/.exec(t)
  if (m && !timer && m[1]!.split(' ').length <= 6 && !/\b(?:to|for|more|of|until|in)\b/.test(m[1]!)) {
    const seconds = /\b(?:seconds?|minutes?|mins?|hours?|half)$/.test(m[1]!) ? parseDuration(m[1]!) : null
    if (seconds && seconds <= 24 * 3600) return { key: 'timer_set', seconds }
  }
  if (timer) {
    let what = timer[3] ? `${timer[2]} ${timer[3]}` : timer[2] ?? ''
    let label = (timer[1] ?? '').trim()
    // "ten minutes for the pasta", "ten minutes called pasta"
    const named = / (?:for|called|named|labelled) (?:the |my )?([a-z' ]+)$/.exec(what)
    if (named && parseDuration(named[1]!) === null) {
      label = named[1]!.trim()
      what = what.slice(0, named.index)
    }
    what = what.replace(/\b(\w+)-(minute|second|hour)\b/g, '$1 $2')
    let seconds = parseDuration(what)
    // "A two minute timer for the tea": the length came first and the name after.
    if (!seconds && label && parseDuration(label.replace(/\b(\w+)-(minute|second|hour)\b/g, '$1 $2'))) {
      seconds = parseDuration(label.replace(/\b(\w+)-(minute|second|hour)\b/g, '$1 $2'))
      label = what.replace(/^(?:the |my |some )/, '').trim()
      if (label.split(' ').length > 3) seconds = null
    }
    if (label && (parseDuration(label) !== null || /^(new|quick|short|long|little|another|second)$/.test(label))) label = ''
    if (seconds && seconds <= 24 * 3600) return { key: 'timer_set', seconds, text: label || undefined }
  }
  m = /^(?:wake me|tell me|let me know|ping me|nudge me) in (.+)$/.exec(t)
  if (m) {
    const seconds = parseDuration(m[1]!)
    if (seconds && seconds <= 24 * 3600) return { key: 'timer_set', seconds }
  }
  m = /^how (?:long|much longer) (?:has|does|have) (?:the |my )?(.+?) (?:got|have|need)(?: left| to go)?$/.exec(t)
  if (m && !/^(?:i|we|it|you|he|she|they)$/.test(m[1]!)) return { key: 'timer_left', text: m[1] }
  m = /^(?:how (?:long|much time)(?:'?s| is)? (?:left|remaining|to go)|how'?s|check)(?: (?:on|for))? (?:the |my )?(?:(.+?) )?timer(?: doing| going)?$|^(?:how (?:long|much time)(?:'?s| is)? (?:left|remaining|to go)|time left|how long to go|timer status|how long until the timer(?: goes off)?|how much longer)$/.exec(t)
  if (m) return { key: 'timer_left', text: m[1] }

  // Changing the calendar: "cancel lunch with Sam", "move the dentist to Friday at ten".
  const change = matchEventChange(t, now, known.events)
  if (change) return change

  // Calendar: "add lunch with Sam to my calendar tomorrow at one", "schedule a meeting on Friday at ten".
  m = /^(?:add|put|schedule|book|create|make|pencil in) (.+?) (?:to|in|on|into) (?:my |the )?(?:calendar|diary|schedule|agenda)(?: (.+))?$/.exec(t) ?? /^(?:schedule|book|pencil in)(?: me)? (.+)$/.exec(t) ?? /^(?:add|create|make|new) (?:a |an )?(?:calendar )?(?:event|appointment|meeting) (.+)$/.exec(t)
  if (m) {
    const said = `${m[1]} ${m[2] ?? ''}`.trim()
    const when = parseWhen(said, now)
    const text = (when ? when.rest : said).replace(/^(?:a |an |the |called |named |for )+/, '').replace(/ (?:called|named)$/, '').trim()
    return { key: 'event_add', text, when: when ?? undefined }
  }

  // Lists.
  const own = known.lists ?? []
  const named = matchListNames(t, own)
  if (named) return named
  const l = putListLast(t, own)
  const listWord = `((?:shopping|grocery|groceries|to ?do|todo|task|chores?|jobs?${own.length ? `|${ownPattern(own)}` : ''}) )?`
  const listed = (pattern: string) => new RegExp(pattern.replace('LIST', `${listWord}list`)).exec(l)
  const listOf = (said: string | undefined): string => (said ? findList(said, own)?.id ?? 'shopping' : 'shopping')
  m = listed('^(?:add|put|stick|pop|write) (.+?) (?:to|on|onto|in|into) (?:my |the |our )?LIST$') ?? /^(?:i need to (?:buy|get)|we need(?: to buy| to get)?(?: more| some more)?|we'?re (?:out of|low on|running low on)|i'?m (?:out of|low on)|buy|get) ()(?!rid of|out|up|lost|ready|going|me\b|a life|well|better|on with|back)(.+)$/.exec(t)
  if (m) {
    const first = /^(?:add|put|stick|pop|write)/.test(t)
    const text = first ? m[1]! : m[2]!
    if ((first || text.split(' ').length <= 6) && !/ (?:one day|some ?day|eventually|at some point|soon|next year|when i can)$/.test(text)) return { key: 'list_add', text, list: first ? listOf(m[2]) : 'shopping' }
  }
  m = /^(?:add|put) (.+?) (?:to|on) (?:my |the )?to ?dos?$/.exec(t) ?? /^(?:add (?:a )?(?:task|to ?do)|new task|i need to do|i (?:have|need) to)(?::)? (.+)$/.exec(t)
  if (m && m[1]!.split(' ').length <= 10 && !/\b(leave|go|sleep|pee|sneeze|focus|concentrate|relax|calm down|breathe|think|be up|wake up|get up|remember)\b/.test(m[1]!) && !/ (?:one day|some ?day|eventually|at some point|soon|next year|when i can)$/.test(m[1]!)) return { key: 'list_add', text: m[1]!, list: 'todo' }
  m = listed('^(?:what\'?s|what is|what do i have|what have i got|read(?: me| out)?|tell me what\'?s|show me|check) (?:on |in |left on )?(?:my |the |our )?LIST$') ?? listed('^(?:my |the )?LIST$') ?? /^what do (?:i|we) need(?: to buy| to get| from the shops?)?()$/.exec(t) ?? /^what(?:'?s| is) (?:on )?my (to ?dos?)$/.exec(t)
  if (m && (m[1] !== undefined || !/^(?:my |the )?list$/.test(l))) return { key: 'list_read', list: listOf(m[1]) }
  m = listed('^(?:clear|empty|wipe|delete|reset) (?:my |the |our )?LIST$')
  if (m) return { key: 'list_clear', list: listOf(m[1]) }
  m = listed('^(?:remove|take|cross|tick|scratch|delete|strike) (?:off )?(.+?) (?:from|off|off of) (?:my |the |our )?LIST$') ?? /^(?:cross off|tick off|check off|i(?:'ve| have)? (?:bought|got|done|finished|packed)) (.+)()$/.exec(t)
  if (m && m[1]!.split(' ').length <= 8) return { key: 'list_remove', text: m[1]!.replace(/^(?:the |some )/, ''), list: m[2] ? listOf(m[2]) : undefined }

  // Things to remember.
  m = /^(?:remember|note|make a note|take a note|write down|keep in mind|don'?t forget)(?: that| this|:)? (.+)$/.exec(t)
  if (m && !/^(?:to remind|me|when|how|the time|that time|the day|what)\b/.test(m[1]!)) return { key: 'remember', text: m[1]! }
  m = /^forget (everything|all of it|it all|all that|everything i (?:told|said to) you|all (?:my|your) notes)$/.exec(t)
  if (m) return { key: 'forget', target: 'all' }
  m = /^forget (?:about )?(that|it|the last one|what i (?:just )?said|.+)$/.exec(t)
  if (m && t !== 'forget it') return { key: 'forget', target: /^(that|it|the last one|what i (just )?said)$/.test(m[1]!) ? '' : m[1]! }

  // Do not disturb, with or without a length.
  m = /^(?:do not disturb|don'?t (?:disturb|bother|interrupt|talk to) me|do not (?:bother|interrupt) me|no interruptions|d n d|dnd|leave me alone|i'?m busy|i'?m in a meeting|i need (?:some )?(?:quiet|peace)|(?:be|stay) quiet|shush|hush|quiet)(?: (?:for|until) (.+))?$/.exec(t)
  if (m && (m[1] || !/^(be quiet|shush|hush|quiet|stay quiet)$/.test(t))) {
    const vague = /^(?:a bit|a while|a little while|a little bit|a moment|now|a sec|a second)$/.test(m[1] ?? '')
    const open = /^(?:i say(?: so)?|i tell you|i'?m (?:done|finished|back|free)|further notice|later)$/.test(m[1] ?? '')
    const seconds = m[1] ? (vague ? 30 * 60 : parseDuration(m[1])) : null
    if (!m[1] || seconds || open) return { key: 'mode_dnd', seconds: seconds ?? undefined }
  }

  // Focus in rounds: "three pomodoros", "two rounds of focus of 30 minutes".
  m = /^(?:start |begin |do |let'?s do |let'?s start |i need |time for )?(\w+) (?:pomodoros|focus sessions|focus rounds|focus blocks|rounds of (?:focus|pomodoro|deep work|work))(?: (?:for|of) (.+?)(?: each)?)?$/.exec(t)
  if (m) {
    const rounds = parseNumber(m[1]!)
    const seconds = m[2] ? parseDuration(m[2]) : null
    if (rounds !== null && rounds >= 1 && rounds <= 8 && (!m[2] || seconds)) return { key: 'focus_start', seconds: seconds ?? undefined, numbers: [rounds] }
  }
  if (/^(?:pause|hold|freeze) (?:the |my |this )?(?:focus|pomodoro|focus time|session|round|break)(?: session| timer| time)?$|^(?:hold on|one moment|give me a (?:minute|moment|sec|second)) (?:with |on )?(?:the |my )?(?:focus|pomodoro|session)$/.test(t)) return { key: 'focus_pause' }
  if (/^(?:resume|continue|carry on(?: with)?|unpause|restart|go on with) (?:the |my |this )?(?:focus|pomodoro|focus time|session|round|break)(?: session| timer| time)?$|^(?:i'?m |i am )?back to work$|^let'?s (?:get back to|carry on with) (?:it|work|the session)$/.test(t)) return { key: 'focus_resume' }
  if (/^(?:skip|end|stop|cut|no) (?:the |my |this )?break$|^(?:i don'?t (?:need|want) a break|break'?s over|(?:start |begin )?(?:the )?next (?:round|session|pomodoro)|let'?s keep going)$/.test(t)) return { key: 'focus_skip' }
  if (/^(?:how(?:'?s| is) (?:the |my )?(?:focus|pomodoro)(?: session| time)?(?: going)?|how (?:long|much)(?: time| longer| focus time| more)?(?: is| have i got| do i have)?(?: left)? (?:in|on|of|until|till) (?:the |my |this )?(?:focus|pomodoro|session|round|break)(?: session| time)?(?: is)?(?: left| over| ends?)?|how (?:long|much)(?: time| longer)?(?: is| until| till)? (?:the |my )?(?:break|focus time|focus session)(?: is)?(?: left| over)?|(?:which|what) round(?: is it| is this| am i on| are we on)|how many (?:rounds|sessions|pomodoros)(?: are| have i| do i have)? (?:left|to go|done)|am i (?:still )?(?:focusing|on a break|in a focus session))$/.test(t)) return { key: 'focus_status' }
  if (/^(?:let'?s |can we |i need (?:to|a) |i want to |time (?:to|for a) |help me |lead (?:me through )?(?:a |some )?|guide me through (?:a |some )?|do (?:a |some )?|show me (?:a |some )?)?(?:(?:have |do )?a )?(?:quick |little |desk |good )?stretch(?:es|ing)?(?: with me| together| break| time| exercises?| routine)?$/.test(t)) return { key: 'stretch' }

  // Focus: "focus for 45 minutes", "start a pomodoro".
  m = /^(?:start |begin |do |let'?s do |let'?s start |i need |time for )?(?:a |an |some |my )?(?:focus|pomodoro|deep work|concentration)(?: session| mode| time| timer| block)?(?: (?:for|of) (.+))?$/.exec(t) ?? /^(?:let'?s focus|i need to (?:focus|concentrate)|help me (?:focus|concentrate)|focus)(?: (?:for|of) (.+))?$/.exec(t)
  if (m) {
    const seconds = m[1] ? parseDuration(m[1]) : null
    // "Pomodoro" means the whole set: rounds with breaks between.
    if (!m[1] || seconds) return { key: 'focus_start', seconds: seconds ?? undefined, target: /pomodoro/.test(t) ? 'set' : undefined }
  }

  // Numbers: volume, brightness, a random pick.
  m = /^(?:set |turn |put |change )?(?:the |your )?volume (?:to |at |up to |down to )?(.+)$/.exec(t)
  if (m) {
    const n = numberIn(m[1]!)
    if (n !== null && n >= 0 && n <= 100) return { key: 'volume_set', numbers: [n] }
  }
  m = /^(?:set |turn |put |change )?(?:the |your )?(?:screen )?brightness (?:to |at |up to |down to )?(.+)$/.exec(t)
  if (m) {
    const n = numberIn(m[1]!)
    if (n !== null && n >= 0 && n <= 100) return { key: 'brightness_set', numbers: [n] }
  }
  m = /^(?:pick|choose|give me|think of|say|generate) (?:a |any )?(?:random )?number(?: (?:between|from) (.+?) (?:and|to) (.+))?$|^(?:a )?random number(?: (?:between|from) (.+?) (?:and|to) (.+))?$/.exec(t)
  if (m) {
    const lo = numberIn(m[1] ?? m[3] ?? '1') ?? 1
    const hi = numberIn(m[2] ?? m[4] ?? '10') ?? 10
    return { key: 'pick_number', numbers: [Math.min(lo, hi), Math.max(lo, hi)] }
  }

  // Games.
  m = /^(?:(?:ask|shake|consult) the )?(?:magic )?(?:eight|8) ?ball(?: (.+))?$/.exec(t)
  if (m) return { key: 'eightball', text: m[1] }
  m = /^(?:(?:let'?s )?play )?rock paper scissors(?: (rock|paper|scissors))?$/.exec(t) ?? /^(?:i (?:choose|pick|play|say|go) )?(rock|paper|scissors)$/.exec(t)
  if (m) return { key: 'rps', text: m[1] }

  // The look that was chosen, without anything on top: "use your normal eyes", "stop dressing up", "take the cake off".
  m = /^(?:(?:just |only )?(?:use|wear|show(?: me)?|put on|put|give me|i want|i want to see|go back to|(?:switch|change|go|set|turn)(?: it| them)?(?: back)? to|have|keep)) (?:back )?(?:on )?(?:your |the |my )?(default|normal|usual|regular|ordinary|plain|standard|original|own) (?:face|eyes?|chest|look|expression|face and chest|eyes and chest)(?: back)?(?: on)?(?: again| now)?$/.exec(full)
    ?? /^(?:switch|change|put|set|turn) (?:your |the )?(?:face|eyes?|chest|look|expression)(?: back)? to (?:the |your )?(default|normal|usual|regular|ordinary|plain|standard|original)(?: ones?| face| eyes| look)?(?: again| now)?$/.exec(full)
    ?? /^(?:your )?(default|normal) (?:face|eyes|look)$/.exec(full)
  if (m) return { key: 'look_own', target: m[1]! }
  if (/^(?:stop|no more|enough with the) (?:dressing up|(?:wearing )?(?:the |that |your )?(?:costume|fancy dress|birthday (?:face|eyes|look|cake)|party (?:face|eyes|look)|star eyes|cake))$|^(?:take|get) (?:the |that |your )?(?:birthday cake|cake|costume|party (?:face|hat)|star eyes) off(?: (?:your|the) (?:chest|face))?$|^(?:wear|show|use|put on) the (?:face|eyes|look) (?:that )?i (?:chose|picked|set)(?: for you)?$/.test(full)) return { key: 'look_own', target: '' }

  // Whole looks: "switch to your evening look", "put on the work look", "change your look".
  m = /^(?:next|another|a different|a new) (?:look|outfit)$|^(?:change|switch|swap) (?:your |the )?(?:look|looks|outfit)$|^(?:wear|put on|try|give me|show me) (?:something else|(?:a|the|your|an) ?(?:other|another|next|different|new) (?:look|outfit))$/.exec(full)
  if (m) return { key: 'look_wear', target: '' }
  m = /^(?:(?:switch|change|go|swap)(?: back)? (?:in)?to|wear|put on|use|try|try on|go back to|give me|get into) (?:your |the |my |a |an )?(.+?) (?:look|outfit)(?: again| now| on)?$/.exec(full) ?? /^(?:put|get) (?:your |the |my )?(.+?) (?:look|outfit) on$/.exec(full) ?? /^(?:your |the |my )?(.+?) (?:look|outfit) on$/.exec(full)
  if (m && m[1]!.split(' ').length <= 4) return { key: 'look_wear', target: /^(?:next|other|another|different|new)$/.test(m[1]!) ? '' : m[1]! }

  // Pictures on its face: "show the logo", "show us the picture of the beach", "take the logo away".
  if (/^(?:take|put) (?:the |that |your )?(?:logo|picture|photo|image) (?:away|off|down)(?: again)?$|^(?:take away|take down|take off|hide|remove|stop showing) (?:the |that |your )?(?:logo|picture|photo|image)$|^no more (?:logo|picture|photo)$|^(?:logo|picture|photo) off$/.test(t)) return { key: 'picture_hide' }
  m = /^(keep|leave)? ?(?:show(?:ing)?(?: me| us| them| everyone| everybody)?|display|put up|put|let me see|let'?s see)? ?(?:the |our |my |your )((?:[a-z0-9']+ ){0,3}?(?:logo|picture|photo|image)(?: of (?:the |my |our |a )?[a-z0-9' ]+?)?)(?: (?:up|on)?(?: (?:on )?(?:your |the )(?:face|screen|display))?)?(?: again| please)?$/.exec(t)
  if (m && /^(?:keep|leave|show|display|put|let)/.test(t) && !/\bchest\b/.test(t)) {
    const target = m[2]!.replace(/^(?:picture|photo|image)(?: of (?:the |my |our |a )?)?/, '').replace(/ (?:picture|photo|image)$/, '').trim()
    return { key: 'picture_show', target, text: m[1] ? 'keep' : undefined }
  }

  // Faces and chest drawings by name: "show me your angry face", "look surprised", "draw a heart".
  m = /^(?:show me|show us|do|let me see|let'?s see) (?:all )?(?:of )?(?:your |the )?(?:faces|expressions|emotions|moods|feelings)$/.exec(t)
  if (m) return { key: 'show_face', target: 'all' }
  m = /^(?:make|pull|do|show me|show us|give me|let me see|let'?s see) (?:me )?(?:a |an |your |another |a different |the )?(?:(funny|silly|random|[a-z]+(?: [a-z]+)?) )?face$/.exec(t) ?? new RegExp(`^(?:look|be|act|get|go|pretend to be|pretend you'?re) (${faceWords})$`).exec(t)
  if (m) return { key: 'show_face', target: m[1] ?? '' }
  m = /^(?:show me|show us|do|play|let me see) (?:all )?(?:of )?(?:your |the )?chest(?: animations| drawings| pictures| lights)?$/.exec(t)
  if (m) return { key: 'show_chest', target: 'all' }
  m = /^(?:show|draw|play|display|put|light up|make)(?: me| us)? (?:a |an |the |some |your )?(.+?) (?:on|in|with) (?:your |the )?(?:chest|matrix|leds?|lights|tummy|belly|heart)$/.exec(t) ?? /^draw(?: me| us)? (?:a |an |the |some )?(.+)$/.exec(t)
  if (m && m[1]!.split(' ').length <= 4) return { key: 'show_chest', target: m[1]! }

  // Counting, on its chest.
  m = /^count (?:up )?(?:to|until|up to) (.+)$/.exec(t)
  if (m) {
    const n = numberIn(m[1]!)
    if (n !== null && n >= 1 && n <= 99) return { key: 'count', target: 'up', numbers: [n] }
  }
  m = /^count ?down(?: from)? (.+)$/.exec(t) ?? /^count (?:backwards|back|down) from (.+)$/.exec(t)
  if (m) {
    const n = numberIn(m[1]!)
    if (n !== null && n >= 1 && n <= 99) return { key: 'count', target: 'down', numbers: [n] }
  }

  // Handy answers: conversions, the time elsewhere, the moon, what to wear, spelling, choosing.
  const converted = tryConvert(t, numberIn)
  if (converted) return { key: 'convert', text: JSON.stringify(converted) }
  m = /^(?:what(?:'s| is) the time|what time is it|what time(?:'s| is) it|time|the time)(?: right now| now)? (?:in|over in|at) (.+?)(?: right now| now)?$/.exec(t)
  if (m && cityZones[m[1]!.replace(/^the /, 'the ')]) return { key: 'time_in', target: m[1]! }
  // A city spelled the way it sounded: "Tokio", "Jo'burg".
  const city = m && m[1]!.length >= 4 ? Object.keys(cityZones).find((c) => Math.abs(c.length - m![1]!.length) <= 1 && c[0] === m![1]![0] && editDistance(c, m![1]!) === 1) : undefined
  if (city) return { key: 'time_in', target: city }
  if (/^(what'?s|how'?s|what is|how is) the moon( doing| like| looking| up to)?( tonight| today| now)?$|^(what(?:'s| is) the )?(moon phase|phase of the moon)( is it)?( tonight| today)?$|^is (it|there) a (full|new) moon( tonight| today)?$|^when(?:'s| is) the next (full|new) moon$|^what (?:phase is the moon|is the moon doing)( tonight)?$/.test(t)) return { key: 'moon', target: /next new|a new moon/.test(t) ? 'new' : 'full' }
  m = /^(?:do|will|should|would) i (?:need|take|bring|pack|wear|want)(?: to (?:take|bring|wear|pack))? (?:an? |my |some )?(umbrella|raincoat|rain jacket|jacket|coat|jersey|jumper|sweater|hoodie|sunscreen|sunblock|hat|shorts|scarf|gloves)( today| tomorrow| tonight)?$/.exec(t) ?? /^what (?:should|shall|do) i (wear|put on)( today| tomorrow| tonight)?$/.exec(t) ?? /^(?:is it|will it be) (jacket|shorts|jersey|t-?shirt|coat|umbrella) weather( today| tomorrow)?$/.exec(t)
  if (m) return { key: 'umbrella', target: m[1]!, text: /tomorrow/.test(m[2] ?? '') ? 'tomorrow' : 'today' }
  m = /^(?:how do (?:you|i|we) spell|how is|how'?s|spell|can you spell|could you spell)(?: the word)? (.+?)(?: spelled| spelt| for me)?$/.exec(t)
  if (m && /spell/.test(t) && m[1]!.split(' ').length <= 3) return { key: 'spell', text: m[1]! }
  m = /^(?:choose|pick|decide|select)(?: for me)? between (.+ and .+)$/.exec(t) ?? /^(?:choose|pick|decide|select)(?: for me)?(?: between| from| one of| one)?:? (.+ or .+)$/.exec(t) ?? /^(?:should i (?:have|get|do|pick|choose|make|go for|eat|drink|watch|play)|what should i (?:have|pick|choose),?) (.+ or .+)$/.exec(t) ?? /^(.+ or .+),? (?:you choose|you decide|you pick|choose for me|pick one)$/.exec(t)
  if (m && !/\bnumber\b/.test(m[1]!)) {
    const options = m[1]!.split(/,| or | and /).map((o) => o.trim().replace(/^(?:a |an |the |some )/, '')).filter(Boolean)
    if (options.length >= 2 && options.length <= 8) return { key: 'choose', text: options.join('|') }
  }

  // Little games and stories.
  if (/^(?:(?:let'?s|can we|shall we|i want to|i'?d like to|do you want to|want to|wanna) play(?: a| some)?(?: games?| something)?(?: with me| together)?|play (?:a game|something|with me)|what (?:games )?(?:can|could|shall|do) (?:we|you|i) (?:play|know)|what games (?:do you (?:know|have|play)|have you got|are there)|(?:do you )?know any games|games|entertain me)$/.test(t)) return { key: 'games' }
  if (/^(?:let'?s |can we |i want to )?(?:play )?(?:a |the )?(?:guess(?:ing)? (?:the|a|my) number|number guessing|higher or lower)(?: game)?$/.test(t)) return { key: 'guess_start' }
  // Twenty questions, either way round.
  if (/^(?:(?:let'?s |can we |shall we |i want to |i'?d like to |wanna )?(?:play |do |have )?(?:a game of |a round of )?(?:twenty|20) questions(?: with me| again)?|i'?m thinking of (?:something|a thing|an? (?:animal|object|thing))|i(?:'?ve| have) (?:thought of|got) (?:something|one)|guess what i'?m thinking(?: of| about)?|(?:can you |try to |you )?guess what i'?m thinking(?: of| about)?|i'?ll think of (?:something|one)(?: and you (?:guess|ask)(?: it)?)?|you (?:guess|ask(?: the questions)?)|read my mind)$/.test(t)) return { key: 'twenty_guess' }
  if (/^(?:(?:you |now you |your turn to )?think of (?:something|a thing|one|an? (?:animal|object))(?: and i(?:'?ll| will) (?:guess|ask)(?: it)?| for me)?|(?:twenty|20) questions (?:and|but) i(?:'?ll| will)? (?:guess|ask)|i(?:'?ll| will| want to) (?:guess|ask(?: the questions)?)(?: this time)?|let me (?:guess|ask(?: the questions)?)|my turn to (?:guess|ask)|you think of (?:something|one)|(?:let'?s )?swap(?: sides| over| roles)?|other way round)$/.test(t)) return { key: 'twenty_think' }
  // The quiz: a round, a topic, a number of questions.
  if (/^(?:what (?:can|could) you (?:quiz|test|ask) me (?:on|about)|(?:what|which) (?:quiz |trivia )?(?:topics|subjects|categories|quizzes)(?: (?:do you (?:have|know|do)|have you got|are there|can i (?:pick|choose)(?: from)?))?|what (?:quizzes|kinds? of quiz(?:zes)?) (?:do you (?:have|know)|are there))$/.test(t)) return { key: 'quiz_topics' }
  if (/^(?:what(?:'?s| is) (?:(?:my|our) (?:quiz |trivia )?|the (?:quiz|trivia) )(?:score|best score|high score|record|best round)(?: today| in the quiz)?|how(?: am i| did i| have i)(?: doing| do| done)? (?:in|at|on) the quiz|how many (?:quiz )?(?:questions )?(?:have|did) i (?:got|get|gotten) right(?: today)?|quiz score)$/.test(t)) return { key: 'quiz_score' }
  m = /^(?:(?:give|ask) me |let'?s (?:do|have|play) |do |i want |can we (?:do|have) )?(?:a round of |a quiz of |a quiz with )?(\w+|\d+) (?:quiz |trivia )?questions?(?: (?:quiz|round))?(?: (?:on|about|of) (.+))?$/.exec(t)
  if (m && !/^(?:a|an|another|some|the|next|any|more|my|your|few)$/.test(m[1]!)) {
    const count = parseNumber(m[1]!)
    if (count !== null && count >= 1 && count <= 20) return { key: 'quiz_start', numbers: [count], text: m[2]?.replace(/^(?:the |a )/, '').trim() || undefined }
  }
  m = /^(?:quiz|test) me (?:on|about|in) (.+)$/.exec(t)
    ?? /^(?:(?:let'?s |can we |i want (?:to )?)?(?:play |do |have |start |give me |ask me )?)?(?:a |an |some |another )?(?:quiz|trivia|trivia quiz|questions?)(?: game| round| questions?)? (?:on|about) (.+)$/.exec(t)
    ?? /^(?:(?:let'?s |can we )?(?:play |do |have |start |give me )?)?(?:a |an |some |another )(.+?) (?:quiz|trivia)(?: round| game)?$/.exec(t)
    ?? /^(?:ask me )(?:a |some |another )?(?:questions? )?about (.+)$/.exec(t)
  if (m && m[1]!.split(' ').length <= 6 && !/^(?:quick|short|little|pub|general knowledge|new|fun|good|proper|another|trivia|quiz)$/.test(m[1]!)) return { key: 'quiz_start', text: m[1]!.replace(/^(?:the |a )/, '').trim() }
  if (/^(?:quiz me|test me|ask me (?:a|another|some) (?:quiz |trivia |general knowledge )?questions?|(?:let'?s |can we )?(?:play |do |have |start )?(?:a |some |another )?(?:quick |short |little |pub |general knowledge |new |fun )?(?:quiz|trivia)(?: game| question| round)?|another (?:question|one|round)|next question|(?:let'?s )?(?:go|play) again)$/.test(t)) return { key: 'quiz_start' }
  if (/^(?:tell me |give me |ask me |do you know |got )?(?:a|another|any) riddles?$|^riddle me(?: this)?$|^(?:the )?riddles?$/.test(t)) return { key: 'riddle' }
  // Stories: any, of a kind, about something; and picking one up that was stopped.
  if (/^(?:carry on|continue|go on|keep going|and then|then what|what happen(?:s|ed) next|where were we|finish (?:it|the story|the stretch)|(?:carry on|continue|go on|keep going) with (?:it|the story|the stretch)|(?:carry on|continue|resume|finish) (?:the |that |your )?(?:story|stretch|stretching))$/.test(t)) return { key: 'story_continue' }
  if (/^(?:(?:what|which) stories (?:do you (?:know|have)|have you got|can you tell|are there)|(?:do you )?know any (?:good )?stories|what stories)$/.test(t)) return { key: 'story_list' }
  m = /^(?:(?:tell|read|give) (?:me|us) |i want |i'?d like |how about |let'?s (?:have|hear) |make up |make me up |make (?:me|us) |write (?:me |us )?|invent )?(?:a|an|another|one more|the|your)? ?(?:(?:very )?(?:short|little|quick|new|good|nice) )?(funny|silly|happy|bedtime|sleepy|night ?time|good ?night|adventure|exciting|scary|spooky|brave)? ?(?:story|tale)(?: time)?(?: (?:about|with|of|on|where) (.+))?$/.exec(t)
  if (m && /story|tale/.test(t)) {
    const kind = !m[1] ? undefined : /funny|silly|happy/.test(m[1]) ? 'funny' : /bed|sleep|night/.test(m[1]) ? 'bedtime' : 'adventure'
    return { key: 'story', target: kind, text: m[2]?.replace(/^(?:a |an |the |some )/, '').trim() || undefined }
  }

  // Habits: "ask me every day at six if I did my exercises", "new habit: ...", "stop the exercises habit".
  m = /^(?:ask|check with) me (.*?)\b(?:if|whether) (i(?:'ve| have)? .+)$/.exec(t)
  if (m && /\b(?:every|each|daily|weekdays|weekends)\b/.test(`${m[1]} ${m[2]}`)) return { key: 'habit_new', text: `${m[2]} ${m[1]}`.trim() }
  m = /^(?:(?:start|add|make|set up|create|track|begin) )?(?:a |the |my )?(?:new )?habit(?: of| to| called| for)? (.+)$/.exec(t)
  if (m && (/^(?:start|add|make|set up|create|track|begin|new)/.test(t))) return { key: 'habit_new', text: m[1]! }
  m = /^(?:stop|delete|remove|forget|cancel|drop|end) (?:the |my )?habit(?: of| to| called| about)? (.+)$/.exec(t) ?? /^(?:stop|delete|remove|forget|cancel|drop|end) (?:the |my )?(.+?) habit$/.exec(t)
  if (m) return { key: 'habit_stop', text: m[1]! }

  // Birthdays, water, snooze, a pinned countdown.
  m = /^(?:remember (?:that )?|note (?:that )?)?(.+?)(?:'s|s') birthday is (?:on )?(.+)$/.exec(t)
  if (m && !/^(my|your|the|his|her|their)$/.test(m[1]!) && m[1]!.split(' ').length <= 3) return { key: 'birthday_add', text: m[1]!, when: dayOf(m[2]!, now, true) ?? undefined }
  m = /^i(?:'ve| have)? (?:just )?(?:drank|drunk|had|finished) (?:(a|an|another|one|two|three|four) )?(?:big |small |whole )?(?:glass|glasses|cup|cups|bottle|bottles|mug|mugs)(?: of water)?$/.exec(t)
  if (m ?? /^(?:i (?:just )?(?:drank|had) (?:some |my )?water|log (?:a |my )?(?:glass of )?water|add (?:a )?(?:glass of )?water|water (?:done|logged)|i'?m hydrated)$/.test(t)) return { key: 'water_add', numbers: [({ two: 2, three: 3, four: 4 } as Record<string, number>)[m?.[1] ?? ''] ?? 1] }
  if (/^how much water (?:have i|did i) (?:had|drunk|drank|drink|have)(?: today| so far)?$|^how many (?:glasses|cups)(?: of water)?(?: have i had| did i have| did i drink)?(?: today| so far)?$|^water count$/.test(t)) return { key: 'water_add', numbers: [0] }
  m = /^snooze(?: it| that| the alarm| this)?(?: for (.+))?$/.exec(t) ?? /^(?:give me |just |only )?(.+?) more (?:minutes?|mins?)(?: please)?$/.exec(t)
  if (m) return { key: 'snooze', seconds: m[1] ? (parseDuration(/\d|second|minute|hour/.test(m[1]) && /minute|hour|second/.test(m[1]) ? m[1] : `${m[1]} minutes`) ?? undefined) : undefined }
  if (/^(?:stop|clear|cancel|remove|unpin|forget) (?:the |my |that )?count ?down$/.test(t)) return { key: 'countdown_pin', target: 'off' }
  m = /^(?:pin (?:a |the )?count ?down (?:to|for|until)|(?:start |show (?:me )?|keep )?(?:a |the )?count ?down (?:to|for|until)|count (?:the )?days (?:to|until|till)|keep counting (?:down )?(?:to|until)) (.+?)(?: on your chest)?$/.exec(t)
  if (m && numberIn(m[1]!) === null) return { key: 'countdown_pin', text: m[1]!.replace(/^(?:the |my )/, (x) => (x === 'my ' ? 'my ' : '')), when: dayOf(m[1]!, now) ?? undefined }

  // Rain, sea or a fan, and stopping whatever plays after a while.
  const sound = matchSounds(t, now)
  if (sound) return sound

  // Music: "play Dire Straits", "put on some jazz", "next song", "what's playing?"
  if (/^(stop|pause|turn off|switch off|kill|end|cut)( the| this| that)? (music|song|radio|tune|playing|playback|spotify)$|^(music|radio|spotify) (off|stop)$|^(pause|stop playing|pause it|pause that)$/.test(t)) return { key: 'music_stop' }
  if (/^(resume|unpause|continue|carry on|keep)( the| playing| with)*( music| song| playing)?$|^(play|music) (again|on)$|^resume$/.test(t) && /resume|unpause|music|song|playing|again/.test(t)) return { key: 'music_resume' }
  m = /^(?:(next)|skip|(previous|last|go back(?: a| one)?|back(?: a| one)?))(?: (?:the|this|that|one|a))?(?: (?:song|track|tune|one|station))?$/.exec(t) ?? /^(?:play|put on) (?:the )?(?:(next)|(previous|last)) (?:song|track|one|station)$/.exec(t) ?? /^(?:i (?:don'?t|do not) like this (?:song|one)|change the (?:song|station)|another (?:song|station)|something else)()()$/.exec(t)
  if (m && !/^(last|back|next)$/.test(t)) return { key: 'music_next', target: m[2] ? 'back' : 'next' }
  if (/^(what'?s|what is|which song is|what song is|what music is|who'?s|who is|who sings|who plays)( this| that| it)?( song| tune| track| music)?( playing| on| this| called)?( now| right now)?$/.test(t) && /playing|song|tune|track|sings|music|on$/.test(t)) return { key: 'music_what' }
  m = /^(?:turn|make|put) (?:the |that |this )?(?:music|song|radio|spotify) (up|down|louder|quieter|softer|lower|higher)$/.exec(t) ?? /^(?:music|song|radio) (up|down|louder|quieter|softer)$/.exec(t) ?? /^turn (up|down) the (?:music|song|radio)$/.exec(t)
  if (m) return { key: 'music_volume', target: /up|louder|higher/.test(m[1]!) ? 'up' : 'down' }
  // "Play some jazz for half an hour" stops by itself.
  const { rest: toPlay, seconds: playFor } = takeLength(t, now)
  m = /^(?:can you |could you |will you )?(?:play|put on|start playing|shuffle|i want to (?:hear|listen to)|i'?d like to (?:hear|listen to)|let'?s (?:hear|listen to)|listen to)(?: me| us)?(?: (.+?))?(?: on (?:spotify|the speakers?|my speakers?))?(?: for me| please)?$/.exec(toPlay)
  if (m && !/^(a |me a |us a )?(little )?(song|tune)$|game|quiz|trivia|rock paper|guess|riddle|hide and seek|dead|with me|simon says|twenty questions|^it (?:cool|safe|by ear|again)$|^(?:along|nice|fair|ball|safe|around)$|i spy|chest|a joke|a trick|a story/.test(m[1] ?? '')) {
    return { key: 'music_play', text: (m[1] ?? '').replace(/^(some |a bit of |a little |the song |the album |the artist |the band |the station |the playlist |songs by |music by |something by |anything by )/, '').trim(), ...(playFor ? { seconds: playFor } : {}) }
  }
  m = /^(?:put|stick|pop|get|chuck) (?:some |a bit of |the )?(.+?) on$/.exec(t)
  if (m && /^(?:music|tunes|jazz|rock|pop|classical|the radio|radio|a song|something)$/.test(m[1]!)) return { key: 'music_play', text: /^(music|tunes|a song|something)$/.test(m[1]!) ? '' : m[1]!.replace(/^the /, '') }
  if (/^(music|music please|some music|radio|the radio|some tunes)$/.test(t)) return { key: 'music_play', text: /radio/.test(t) ? 'radio' : '' }

  // "When is sunset?", "what time does the sun come up tomorrow?", "how long is the day?"
  m = /^(?:when(?:'s| is| does| will| did)?|what time(?:'s| is| does| will| did)?|how long (?:until|till|to)) (?:the )?(?:(sunrise|sun ?up|dawn|first light)|(sunset|sun ?down|dusk|nightfall)|sun (?:(rise|come up|get up)|(set|go down|goes down)))( today| tonight| tomorrow| this morning| this evening)?$/.exec(t)
  if (m) return { key: 'sun', target: m[1] || m[3] ? 'rise' : 'set', text: /tomorrow/.test(m[5] ?? '') ? 'tomorrow' : 'today' }
  if (/^(how long is (the day|today|daylight)( today)?|how (much|many hours of) (daylight|sunlight|sun)( is there| do we get| do we have| today)*|how long is it light( today| for)?)$/.test(t)) return { key: 'sun', target: 'day', text: 'today' }

  // "How many days until Christmas?", "how long until Friday?", "when is Halloween?"
  m = /^(?:how (?:many|long) (?:more )?(?:days |sleeps |weeks )?(?:is it |are there |do we have |have we got |is there )?(?:left )?(?:until|till|to|before|til)|(?:days|sleeps) (?:until|till|to)|count the days (?:until|till|to)) (?:it'?s |it is )?(.+)$/.exec(t)
  if (m && !/\b(timer|alarm|reminder|meeting|appointment|event|break|focus|stopwatch)\b/.test(m[1]!)) {
    const target = m[1]!.replace(/^(?:the |my |next )/, (x) => (x === 'my ' ? 'my ' : '')).trim()
    return { key: 'days_until', text: target, when: dayOf(target, now) ?? undefined }
  }
  m = /^when(?:'?s| is) (.+)$/.exec(t)
  if (m && !/\b(timer|alarm|reminder|meeting|appointment|event|next|sunrise|sunset)\b/.test(m[1]!)) {
    const when = dayOf(m[1]!, now, true)
    if (when) return { key: 'days_until', text: m[1]!, when }
    if (/(?:birthday|anniversary)$/.test(m[1]!)) return { key: 'days_until', text: m[1]!, target: 'date' }
  }

  // Sums.
  const answer = trySum(t)
  if (answer !== null) return { key: 'sum', result: answer }

  // "Talk to each other", "have a chat with Moss about the weather".
  const chat = /^(?:(?:you two |both of you |now )?(?:talk|speak|chat) (?:to|with) (each other|one another|the other (?:robot|one)|.+?)|(?:have|start) a (?:little |short |quick |silly )?(?:chat|conversation|talk|natter)(?: (?:with|to) (each other|one another|the other (?:robot|one)|.+?))?|(?:let'?s hear|show us) (?:you|the two of you|you two) (?:talk|chat)(?: to (each other|one another|the other (?:robot|one)))?)(?: (?:about|on) (.+))?$/.exec(t)
  if (chat) {
    const said = chat[1] ?? chat[2] ?? chat[3] ?? ''
    const other = said && !/^(?:each other|one another|the other (?:robot|one))$/.test(said) ? placeOf(said, known.places) : null
    if (/^(?:each other|one another|the other (?:robot|one))$/.test(said)) return { key: 'banter', text: chat[4] }
    // "Have a chat with my mum" is not for two robots; neither is "have a chat", which is meant for the two of you.
    if (other && other.kind !== 'everyone') return { key: 'banter', text: chat[4], places: [other] }
  }

  // Personalities: "switch to grumble", "change personality to captain nova", "next personality", "be reginald".
  const sw = /^(?:switch|change|swap|turn)(?: (?:your|the))?(?: personality| voice| character| mode)?(?: (?:to|into|over to)) (.+)$/.exec(full) ?? /^(?:be|become|talk like|switch personalities?|change personalities?|change (?:your )?personality|switch (?:your )?personality)(?: (.+))?$/.exec(full) ?? /^(next|another|different|new|random) personality$/.exec(t)
  const ask = /^(?:(?:can|could|may) i (?:talk|speak|chat) (?:to|with)|let me (?:talk|speak|chat) (?:to|with)|i want(?: to (?:talk|speak) to)?|bring (?:back|out|me)|get me|give me|put) (.+?)(?: again| on| back)?$/.exec(full)
  if (ask && personalityNames.some((n) => samePersonality(n, ask[1]!))) return { key: 'switch', target: ask[1]! }
  if (sw) {
    const raw = (sw[1] ?? '').replace(/^(?:the |a )/, '').replace(/ (?:personality|one|please|mode)$/, '').trim()
    const target = raw || 'next'
    const known = target === 'next' || ['next', 'another', 'different', 'new', 'random'].includes(target) || personalityNames.some((n) => samePersonality(n, target))
    // "be quiet" and friends aren't personalities: only take "be X" when X is one. The same for "switch to silent mode".
    if (known || (!/^(?:be|become|talk like)\b/.test(full) && !/\bmode$/.test(full))) return { key: 'switch', target: ['another', 'different', 'new', 'random'].includes(target) ? 'next' : target }
  }
  return null
}

/**
 * Which built-in command a sentence is, if any. `personalityNames` lets "switch to Reginald" work
 * with personalities the person wrote themselves; `now` is the robot's wall-clock time, for
 * "remind me at three"; `known` the owner's lists and events, and the rooms and robots for "tell the kitchen".
 */
export function matchCommand(heard: string, robotName = '', personalityNames: string[] = [], now = new Date(), known: Known = {}): CommandMatch | null {
  const t = normalizeHeard(heard, robotName, personalityNames)
  if (!t || t.split(' ').length > 40) return null
  // "Turn off the kitchen lights". Only what is really there, by its name or its room, so nothing else is taken for a lamp.
  const home = matchHome(heard, robotName, personalityNames, known.home)
  if (home) return home
  // "Mute the kitchen", "tell everyone that dinner is ready": before the rest, or it would be "play jazz in the kitchen" by name.
  const elsewhere = matchPlaces(heard, robotName, personalityNames, known.places)
  if (elsewhere) return elsewhere
  // "Switch to Pico" when the robot is called Pico: keep the name at the end for this one.
  const full = normalizeHeard(heard, robotName, personalityNames, false)
  const structured = matchStructured(t, full, now, personalityNames, known)
  if (structured) {
    // A list said with commas ("milk, eggs and bread") is three things, not one.
    if ((structured.key === 'list_add' || structured.key === 'list_remove') && heard.includes(',')) {
      const verb = /\b(add|put|stick|pop|write|buy|get|need|out of|remove|take|cross|tick|bought|got)\b/i.exec(heard)
      const from = verb ? verb.index : 0
      const again = matchStructured(normalizeHeard(heard.slice(0, from) + heard.slice(from).replace(/\s*,\s*(?:and\s+)?/g, ' and '), robotName, personalityNames), full, now, personalityNames, known)
      if (again?.key === structured.key && again.text) structured.text = again.text
    }
    if (structured.text) structured.text = recase(structured.text, heard)
    if (structured.list?.startsWith('new:')) structured.list = recase(structured.list, heard)
    if (structured.when?.rest) structured.when.rest = recase(structured.when.rest, heard)
    return structured
  }
  if (t.split(' ').length > 12) return null
  for (const [key, re] of rules) if (re.test(t)) return { key }
  // "Tea or coffee?": two short things and nothing else is a choice to make.
  const or = /^([a-z']+(?: [a-z']+)?) or ([a-z']+(?: [a-z']+)?)$/.exec(t)
  if (or && !/^(?:more|sooner|now|rain|one|two|either|this|that|him|her|a minute|an hour|a day|five|ten|make|do|take it|like it|believe it|ready|win|trick|truth|sink|all|something|whether|is it|was it|will it)$/.test(or[1]!) && !/^(?:less|later|never|shine|not|no|so|two|three|other|another|die|leave it|lump it|lose|treat|dare|swim|nothing|whatever|something|what|anything)$/.test(or[2]!)) {
    return { key: 'choose', text: `${or[1]!.replace(/^(?:a |an |the |some )/, '')}|${or[2]!.replace(/^(?:a |an |the |some )/, '')}` }
  }
  return null
}

/**
 * Gives words their capitals back. Matching works on lowercase text, but "lunch with Sam" should be
 * kept the way it was said (or the way Whisper wrote it down). The first word of the sentence is
 * left alone: its capital only says it came first.
 */
export function recase(text: string, heard: string): string {
  const original = new Map<string, string>()
  heard.split(/\s+/).forEach((raw, i) => {
    const word = raw.replace(/[’‘]/g, '\'').replace(/^[^\w']+|[^\w']+$/g, '')
    const key = word.toLowerCase()
    if (!key || original.has(key)) return
    if (word !== key && (i > 0 || word.length === 1 || word === word.toUpperCase())) original.set(key, word)
  })
  return text.split(' ').map((w) => original.get(w) ?? w).join(' ')
}

/** "Captain Nova" matches "nova" and "captain nova"; "Reginald" matches "reggie" and "reginald". */
export function samePersonality(name: string, said: string): boolean {
  const a = name.toLowerCase().replace(/[^a-z ]/g, '').trim()
  const b = said.toLowerCase().replace(/[^a-z ]/g, '').trim()
  if (!a || !b) return false
  if (a === b) return true
  const words = a.split(' ')
  if (words.includes(b) && b.length >= 3) return true
  return b.length >= 4 && (a.startsWith(b) || a.split(' ').some((w) => w.startsWith(b.slice(0, 4))))
}
