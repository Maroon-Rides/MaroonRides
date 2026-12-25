//
//  StopCell.swift
//  Maroon Rides Watch App
//
//  Created by Brandon Wees on 1/31/24.
//

import SwiftUI

struct StopCell: View {
  var stop: Stop
  var direction: Direction
  var route: MapRoute
  
  @State var estimates = LoadState<[DepartTime]>.loading
  
  @EnvironmentObject var apiManager: APIManager
  
  func updateStopEstimates() {
    apiManager.getNextDepartureTimes(routeId: route.key, directionIds: [direction.key], stopCode: stop.stopCode)
      .sink(receiveCompletion: { completion in
        if case .failure = completion {
            estimates.fail()
        }
      }, receiveValue: { data in
          estimates = .loaded(data.routeDirectionTimes.first?.nextDeparts ?? [])
      })
      .store(in: &apiManager.cancellables)
  }
  
  // refresh ETA every 30s
  let timer = Timer.publish(every: 30, on: .main, in: .common).autoconnect()
  
  var body: some View {
    VStack {
      HStack {
        Text(stop.name)
        Spacer()
      }
      switch estimates {
      case .loading:
        ProgressView()
          .progressViewStyle(.circular)
          .padding()
      case .failed:
        Text("Error loading stop times")
          .foregroundStyle(.gray)
      case .loaded(let departs):
        if departs.isEmpty {
          HStack {
            Text("No times to show")
              .font(.subheadline)
              .foregroundColor(.gray)
            Spacer()
          }
        } else {
          ScrollView(.horizontal) {
            HStack {
              ForEach(departs.deduplicated(by: \.estimatedDepartTimeUtc), id: \.scheduledDepartTimeUtc) { depart in
                // if first time
                if depart.scheduledDepartTimeUtc == departs.first?.scheduledDepartTimeUtc {
                  TimeBubble(
                    date: (depart.estimatedDepartTimeUtc ?? depart.scheduledDepartTimeUtc)!,
                    isLive: depart.estimatedDepartTimeUtc != nil,
                    color: Color(hex: route.directionList[0].lineColor)
                  )
                } else {
                  TimeBubble(
                    date: (depart.estimatedDepartTimeUtc ?? depart.scheduledDepartTimeUtc)!,
                    isLive: depart.estimatedDepartTimeUtc != nil,
                    color: Color(hex: "#48484a")
                  )
                }
              }
            }
          }
        }
        
      }
      Divider()

    }
    .onReceive(timer, perform: { _ in
      updateStopEstimates()
    })
    .onAppear(perform: {
      updateStopEstimates()
    })
  }
}
