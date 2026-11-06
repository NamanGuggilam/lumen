import CoreGraphics
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
for w in list where (w["kCGWindowOwnerName"] as? String) == "Electron" && (w["kCGWindowLayer"] as? Int) == 0 {
  if let b = w["kCGWindowBounds"] as? [String: Any], (b["Width"] as? Double ?? 0) > 400 { print(w["kCGWindowNumber"]!); break }
}
