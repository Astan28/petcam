# Record whole sessions and replay events by time range

MediaMTX records every session in segments, deletes old ones itself after 7 days, and serves any time range as playable video. An event stores only its start and end time; its footage is that range of the recording. We rejected cutting a separate clip file per event, which would need our own clipping code, clip storage and a second retention rule. The cost is disk space (about 5–6 GB for an 8-hour session) and that footage disappears with the recording; labelled clips are copied out by hand.
