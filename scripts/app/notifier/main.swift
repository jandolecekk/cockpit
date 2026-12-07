// Cockpit Notifier: shows one macOS notification under the cockpit's name and icon, and opens the
// cockpit when it is clicked. scripts/app/notify-install.sh builds it into ~/Applications/Cockpit Notifier.app.
//   cockpit-notifier --title T [--subtitle S] [--body B] [--url U] [--browser NAME] [--group G]
// macOS launches it without arguments when a notification is clicked later; then it only opens the URL.
import AppKit
import UserNotifications

func arg(_ name: String) -> String? {
  let a = CommandLine.arguments
  guard let i = a.firstIndex(of: "--" + name), i + 1 < a.count else { return nil }
  return a[i + 1]
}

func fail(_ message: String, code: Int32) {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(code)
}

final class Notifier: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
  let center = UNUserNotificationCenter.current()

  // Set before launch finishes, so a click that launched the app is delivered here.
  func applicationWillFinishLaunching(_ notification: Notification) {
    center.delegate = self
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    guard let title = arg("title") else {
      // Launched by a click: didReceive follows. Quit if nothing comes.
      DispatchQueue.main.asyncAfter(deadline: .now() + 10) { NSApp.terminate(nil) }
      return
    }
    center.requestAuthorization(options: [.alert, .sound]) { granted, error in
      guard granted else {
        DispatchQueue.main.async {
          fail("notifications are not allowed for Cockpit: System Settings → Notifications → Cockpit \(error.map { "(\($0))" } ?? "")", code: 2)
        }
        return
      }
      let content = UNMutableNotificationContent()
      content.title = title
      if let subtitle = arg("subtitle"), !subtitle.isEmpty { content.subtitle = subtitle }
      content.body = arg("body") ?? ""
      content.threadIdentifier = arg("group") ?? "cockpit"
      content.userInfo = ["url": arg("url") ?? "", "browser": arg("browser") ?? ""]
      content.sound = .default
      let request = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
      self.center.add(request) { error in
        DispatchQueue.main.async {
          if let error { fail("could not show the notification: \(error)", code: 1) }
          exit(0)
        }
      }
    }
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    let info = response.notification.request.content.userInfo
    if let link = info["url"] as? String, let url = URL(string: link), !link.isEmpty {
      open(url, browser: info["browser"] as? String ?? "")
    }
    completionHandler()
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { NSApp.terminate(nil) }
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    completionHandler([.banner, .list, .sound])
  }

  /// In the Dock launcher's browser as an app window when there is one, else in the default browser.
  func open(_ url: URL, browser: String) {
    if !browser.isEmpty {
      let p = Process()
      p.executableURL = URL(fileURLWithPath: "/usr/bin/open")
      p.arguments = ["-na", browser, "--args", "--app=\(url.absoluteString)"]
      if (try? p.run()) != nil { return }
    }
    NSWorkspace.shared.open(url)
  }
}

let app = NSApplication.shared
let notifier = Notifier()
app.delegate = notifier
app.setActivationPolicy(.accessory)
app.run()
