# PetCam

A system that watches a dog through an old phone's camera while nobody is home, detects specific
happenings, and tells the owner.

## Language

**Session**:
One run of PetCam, from the moment it is started until it is stopped, while the dog is home alone.
_Avoid_: Run, shift, recording (a recording is what a session produces)

**Camera phone**:
The old Android phone that captures video and sound and sends them out as the stream.
_Avoid_: Camera, webcam, source

**Stream**:
The live video and sound coming from the camera phone.
_Avoid_: Feed

**Recording**:
The stored stream of a session, kept for a limited time and addressed by time.
_Avoid_: Video, session (a session is the run, not the stored video)

**Footage**:
The part of a recording that falls between an event's start and end time. It is how an event is replayed.
_Avoid_: Clip, event clip

**Detector**:
The part that watches the stream and reports events. It decides nothing else: whether an event
becomes an alert is not its business.
_Avoid_: Analyzer, AI

**Event**:
Something the detector noticed (or the system noticed about itself), with a type, a start time, an end time that stays empty while it is still going on, and a confidence.
_Avoid_: Incident, detection, alarm

**Event type**:
The kind of happening an event is: barking, forbidden zone, crash or sudden noise, or system.
_Avoid_: Category, kind

**System event**:
An event about PetCam itself rather than the dog: the stream has been missing for 60 seconds, or the detector has stopped answering.
_Avoid_: Error, outage

**Forbidden zone**:
An area of the picture, drawn by the owner, that the dog is not allowed to enter. Each has a name, such as "sofa", that its events and alerts carry.
_Avoid_: Restricted area, no-go area

**Alert**:
A short text message sent to the owner's phone about an event, with a link to its footage.
_Avoid_: Notification, push, alarm

**Alert rule**:
The setting for one event type that says what happens when an event of that type crosses its threshold, and the minimum gap between two alerts of that type. The setting is one of **alert**, **log only** or **off**.
_Avoid_: Setting, preference, policy

**Threshold**:
The point at which an ongoing event is serious enough to alert, for example barking that has lasted 20 seconds. An alert goes out at the threshold, not when the event ends.
_Avoid_: Trigger, limit

**Owner**:
The person who lives with the dog and receives the alerts.
_Avoid_: User, customer

**Labelled clip**:
A short excerpt of a recording saved with a hand-written note of what happens in it, used to measure the detector's missed events and false alarms.
_Avoid_: Test clip, sample

## Relationships

- A **session** produces one **recording**.
- The **detector** reports **events** from the **stream**; an **event** has **footage** taken from the **recording**.
- An **alert rule** exists for each **event type** and decides if an **event** becomes an **alert**.
