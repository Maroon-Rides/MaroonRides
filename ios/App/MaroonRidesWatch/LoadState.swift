//
//  LoadState.swift
//  Maroon Rides Watch App
//

enum LoadState<Value> {
  case loading
  case loaded(Value)
  case failed

  var value: Value? {
    if case .loaded(let value) = self { return value }
    return nil
  }

  var isLoading: Bool {
    if case .loading = self { return true }
    return false
  }

  /// Keeps a value that already loaded, so a failed refresh does not remove it from the screen.
  mutating func fail() {
    if value == nil { self = .failed }
  }
}
