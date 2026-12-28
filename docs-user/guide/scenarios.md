# Scenarios

Scenarios are pre-scripted narrative sequences that automate ship state changes during play. They let GMs prepare dramatic moments in advance and execute them with a single click.

## Scenario Concepts

### What Scenarios Do

A scenario is a list of **actions** that run together, or in steps with waits between them:

- Change system status (reactor goes critical)
- Set or adjust system values (shields drop to 50%)
- Change the ship's condition (red alert)
- Show or hide transmissions, sensor contacts and map markers
- Write to the ship's log or raise an alert
- Play and stop sounds

### When to Use Scenarios

Scenarios work best for:

- **Planned narrative beats** - The ambush you know is coming
- **Complex cascades** - Multiple systems failing in sequence
- **Timed events** - Things that happen at specific intervals
- **Reusable situations** - Common encounters you run often

For improvised moments, use direct admin controls instead.

## Creating Scenarios (Admin)

In the admin panel, navigate to **Scenarios** to manage your scripted sequences.

### Basic Structure

A scenario consists of:

1. **Name** - Identifier for the scenario
2. **Description** - What this scenario represents
3. **Actions** - The sequence of things that happen

### Action Types

| Action | What It Does |
|--------|--------------|
| **Set Status** | Change a system's status (operational → critical) |
| **Set Value** | Set a system's value |
| **Adjust Value** | Add to or take from a system's value |
| **Set Posture** | Change the ship's condition |
| **Emit Event** | Add an entry to the ship's log, or an alert |
| **Initiate Hail** | Switch the incoming hail on or off |
| **Toggle Transmission** | Show or hide a transmission you prepared |
| **Toggle Holomap Marker** | Show or hide a marker on a deck map |
| **Toggle Sensor Contact** | Show or hide a contact |
| **Play Audio** | Play an uploaded sound |
| **Play Soundboard Button** | Press a button of a soundboard widget |
| **Stop Audio** | Stop the sound that plays |

### Timed Steps

**+ Add Wait** puts a pause between actions, from 1 second to 1 hour. Drag it to where it belongs.

- Actions without a wait between them are one **step** and happen together
- **next steps at 0:35** counts from the start of the scenario

### Example: Reactor Overload

1. Emit Event: "Power fluctuation detected in main reactor"
2. Set Status: Reactor → degraded
3. *Wait 30 seconds*
4. Adjust Value: Reactor -20
5. Set Posture: Red
6. *Wait 10 seconds*
7. Set Status: Reactor → critical
8. Play Audio: alarm

This scenario has three steps, at 0:00, 0:30 and 0:40.

## Running Scenarios

### Direct Execution

On the **Scenarios** page, or in the dashboard's quick scenarios, click **Execute**. The first step runs at once, and players see it right away.

If any action can't be applied, in any step, nothing changes and you see why.

### While a Timed Scenario Runs

The header of every admin page counts down to the next step. In Player View, only you see it, above the console.

- **Stop** cancels the steps still to come. What already happened stays, and you can undo it. While several run, it asks which one
- Click the scenario's name to see each step, when it runs and what it does
- Several scenarios can run at once. The header shows the one that is due first and how many others run
- The server runs the steps, so you can change pages or close the browser
- If a later step fails, none of it is applied and the rest doesn't run. The header says so until you dismiss it
- If the server restarts, the remaining steps don't run

### Rehearsal

Click **Rehearse** to see what a scenario would change. Nothing is changed. The preview covers all steps together. It doesn't show waits or sounds, and of several ship conditions it shows only the last.

### Undoing a Scenario

After a scenario runs, the header of every admin page shows **Undo** and the scenario's name. After a timed one, it shows once the last step ran or you stopped it, and one undo reverts every step.

1. Click it to see what goes back, what leaves the ship's log, and what can't be undone
2. Click **Undo scenario**

- Only what the scenario changed goes back. Everything else that happened since stays as it is
- **Changed since** marks an item that someone changed after the scenario. The undo still puts it back to its value from before the scenario
- **Earlier runs** lists the last 10 runs, and each can be undone on its own. To undo several, start with the newest
- Runs started by a timer can be undone too
- Nothing can be undone while a scenario still runs. Stop it or let it finish first
- If you edit a system between two steps and a later step changes it too, the undo goes back to before the scenario, not to your edit
- Sounds that already played can't be undone

## Incidents and Tasks

Incidents and tasks are separate from scenarios: create them from the admin pages while a scenario plays.

### Incidents

An **incident** is an ongoing situation affecting the ship:

- Has a name, description, and severity
- Can link to affected systems
- Progresses through states: active → contained → resolved (or failed)

**Incident Severities:**

| Severity | Meaning |
|----------|---------|
| Minor | Annoyance, low priority |
| Moderate | Needs attention soon |
| Major | Significant problem |
| Critical | Immediate threat |

### Tasks

A **task** is work for the crew to complete:

- Assigned to a specific station
- Can have time limits
- Success/failure triggers consequences

**Task Flow:**

```
pending → active (claimed) → succeeded/failed/expired
```

**Task Consequences:**

Tasks can trigger effects on completion:

- **on_success** - What happens if completed successfully
- **on_failure** - What happens if failed
- **on_expire** - What happens if the time runs out. The server applies it at zero, with no GM screen open

Each task finishes once: a second click, or a click after time ran out, changes nothing.

Example: A "Seal hull breach" task might:

- On success: Set hull integrity to operational
- On failure: Reduce atmosphere
- On expire: Set hull to critical

## Sounds and Secrets

- Audio actions play on every open GM screen, however the scenario was started
- While a sound plays, its name and a red **Stop** button show in the GM header, and in the top strip in Player View
- Players hear nothing from their own devices, and they never see a scenario's name
- To tell players something, add an **Emit Event** action with a message
- If the browser blocks a sound, click anywhere on the page once, then play it again
- The red alert klaxon sounds by itself on GM screens when the ship goes to condition red or general quarters, over any music
- If your scenario already plays its own alarm, or you have several GM screens open, switch the klaxon off for a device under **Config → Settings**

## Timers and Scenarios

A countdown timer can run a scenario when it reaches zero. Choose one under **Trigger Scenario** in the timer form.

- **Run it automatically at zero** (on by default) - The server runs the scenario, with no GM screen open
- **Switched off** - The timer stays at zero until you press **Trigger**
- **Trigger** also works before zero, and each timer runs its scenario once
- If time runs out while the server is off, the timer waits for you, and overdue tasks close without consequences

## Scenario Design Tips

### Pacing

- **Build tension gradually** - Start with warnings, escalate to crisis
- **Use waits** - Give players time to react between beats
- **Leave room for player agency** - Tasks let players affect outcomes

### Branching

Scenarios are linear, but you can create branching through task consequences:

- Task success prevents escalation
- After a failed task, you run another scenario or open an incident
- Multiple tasks with different stations create coordination challenges

### Reusability

Design scenarios for reuse:

- Keep them focused (one situation per scenario)
- Use generic system names that match your ship
- Document expected starting conditions

### Testing

Always test scenarios:

1. **Read through** - Do the actions make sense in order?
2. **Rehearse** - Check what changes
3. **Adjust** - Run it on a test ship and tweak waits and values
4. **Document** - Note what state the ship should be in before running

## Example Scenarios

### Hostile Contact

1. Emit Event: alert "Hostile contact on intercept course"
2. Toggle Sensor Contact: show the raider
3. *Wait 10 seconds*
4. Toggle Transmission: show the raider's warning
5. *Wait 20 seconds*
6. Set Posture: Red
7. Set Status: Shields → degraded
8. Adjust Value: Hull -15

### Life Support Cascade

1. Emit Event: "Anomaly in atmospheric processors"
2. *Wait 5 seconds*
3. Set Status: Life support → degraded
4. *Wait 30 seconds*
5. Adjust Value: Atmosphere -10
6. Set Status: Life support → compromised

### Distress Signal

1. Initiate Hail: on
2. *Wait 3 seconds*
3. Toggle Transmission: show the garbled call
4. *Wait 15 seconds*
5. Toggle Transmission: show the clear message with coordinates
6. Initiate Hail: off
