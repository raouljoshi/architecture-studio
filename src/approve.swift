import Foundation
import LocalAuthentication
let context = LAContext()
let receipt = CommandLine.arguments.dropFirst().first ?? "architecture revision"
let gate = DispatchSemaphore(value: 0)
var approved = false
context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Approve " + receipt + " for publication in Architecture Studio") { success, _ in
    approved = success
    gate.signal()
}
gate.wait()
exit(approved ? 0 : 1)
