//
//  RouteDetail.swift
//  Maroon Rides Watch App
//
//  Created by Brandon Wees on 1/31/24.
//

import SwiftUI

struct RouteDetail: View {
  var route: MapRoute
  @EnvironmentObject var apiManager: APIManager
  
  @State var selectedDirection = 0
  @State var patternPaths = LoadState<[GetPatternPathsResponse]>.loading
  @State var favorited: Bool = false
  
  // A refresh can bring a route with fewer directions than the one that was selected.
  var directionIndex: Int {
    route.directionList.indices.contains(selectedDirection) ? selectedDirection : 0
  }
  
  var selectedPath: PatternPath? {
    let directionKey = route.directionList[directionIndex].direction.key
    return patternPaths.value?.first?.patternPaths.first { $0.directionKey == directionKey }
  }
  
  func updatePathData() {
    apiManager.getPatternPaths(
      routeKeys: [route.key]
    )
      .sink(receiveCompletion: { completion in
        if case .failure = completion {
          patternPaths.fail()
        }
      }, receiveValue: { data in
          patternPaths = .loaded(data)
      })
      .store(in: &apiManager.cancellables)
  }
  
  
  var body: some View {
    ScrollView {
      HStack {
        Text(route.shortName)
          .padding([.vertical], 2)
          .padding([.horizontal], 6)
          .font(.system(size: 20).bold())
          .minimumScaleFactor(0.1)
          .lineLimit(1)
          .background(Color(hex: route.directionList[0].lineColor))
          .clipShape(.rect(cornerSize: CGSize(width: 8, height: 8)))
        
        MarqueeText(
          text: route.name,
          font: UIFont.preferredFont(forTextStyle: .headline),
          leftFade: 8,
          rightFade: 8,
          startDelay: 1
        )
          .padding([.leading], 2)
        
        Spacer()
        
        // favorites button
        Button(action: {
          var newFavorites = UserDefaults.standard.array(forKey: "favorites") as? [String] ?? []
          if favorited {
            newFavorites.removeAll(where: {$0 == route.shortName})
          } else {
            newFavorites.append(route.shortName)
          }
          
          favorited = !favorited
          
          UserDefaults.standard.setValue(newFavorites, forKey: "favorites")
        }) {
          if favorited {
            Image(systemName: "star.fill")
              .font(.system(size: 24))
              .foregroundColor(.yellow)
          } else {
            Image(systemName: "star")
              .font(.system(size: 24))
              .foregroundColor(.gray)
          }
          
        }
          .buttonStyle(.plain)
          
      }

      
      if (route.directionList.count > 1) {
        Button(action: {
          selectedDirection = (directionIndex + 1) % route.directionList.count
        }) {
          HStack(alignment: .center) {
            Image(systemName: "chevron.up.chevron.down")
            
            MarqueeText(
              text: "to " + route.directionList[directionIndex].destination,
              font: UIFont.systemFont(ofSize: 16),
              leftFade: 8,
              rightFade: 8,
              startDelay: 1
            )
              .padding([.leading], 2)
          }
          .padding([.vertical], 4)
          .padding([.horizontal], 8)
          .background(.quaternary)
          .cornerRadius(32)
        }
          .buttonStyle(.plain)
      }
      

      if let selectedPath {
        Divider()
        ForEach(Array(selectedPath.patternPoints.enumerated()), id: \.element.key) { i, point in
          if let stop = point.stop {
            StopCell(
              stop: stop,
              // if we are the last element and there is another direction, use that direction for estimate
              // this fixed the "no departure times" that the last element on multidirection route would always have
              direction: route.directionList.count > 1 && i == selectedPath.patternPoints.count-1
                ? route.directionList[directionIndex == 0 ? 1 : 0].direction
                : route.directionList[directionIndex].direction,
              route: route
            )
          }
        }
        .listStyle(.plain)
        

      } else if patternPaths.isLoading {
        ProgressView()
          .progressViewStyle(.circular)
          .scaleEffect(1)
      } else {
        ErrorView(text: "There was an error loading the route")
          .padding(.top, 16)
      }
    }.onAppear(perform: {
      updatePathData()
    })
  }
}

