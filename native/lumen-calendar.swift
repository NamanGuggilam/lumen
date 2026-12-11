// Prints the calendar events of now and the next 36 hours as JSON, for calendar Spaces (Lumen offers to switch to
// the Space that matches an event that is starting, and the tab bar shows what is next).
// Reads the Mac's own calendar store (EventKit), so it sees whatever Calendar.app syncs (Google included).
// macOS asks for calendar access the first time; the prompt names Lumen (the app that runs this helper).
// Output: {"events":[{"title","start","end","calendar"}]}  or  {"error":"denied"|"..."}
import EventKit
import Foundation

func emit(_ obj: Any) -> Never {
  let data = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data("{\"error\":\"encode\"}".utf8)
  FileHandle.standardOutput.write(data)
  exit(0)
}

let store = EKEventStore()
let done = DispatchSemaphore(value: 0)
var granted = false
if #available(macOS 14.0, *) {
  store.requestFullAccessToEvents { ok, _ in
    granted = ok
    done.signal()
  }
} else {
  store.requestAccess(to: .event) { ok, _ in
    granted = ok
    done.signal()
  }
}
done.wait()
guard granted else { emit(["error": "denied"]) }

let now = Date()
let from = now.addingTimeInterval(-12 * 3600)  // events already under way
let until = now.addingTimeInterval(36 * 3600)
let found = store.events(matching: store.predicateForEvents(withStart: from, end: until, calendars: nil))
let next = found.filter { !$0.isAllDay && $0.endDate > now }.sorted { $0.startDate < $1.startDate }.prefix(12)
emit([
  "events": next.map { e in
    [
      "title": e.title ?? "",
      "start": e.startDate.timeIntervalSince1970 * 1000,
      "end": e.endDate.timeIntervalSince1970 * 1000,
      "calendar": e.calendar?.title ?? "",
    ] as [String: Any]
  }
])
