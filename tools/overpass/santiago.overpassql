/*
  Santiago (Providencia / Las Condes) — data for data/santiago/city.json

  How to use:
    1. Open https://overpass-turbo.eu and paste this query.
    2. Area used for the current city.json (south, west, north, east):
         -33.4256, -70.6176, -33.4114, -70.5949
       Either zoom the map to that area (the query uses {{bbox}}),
       or replace {{bbox}} below with those four numbers.
    3. Run, then Export → GeoJSON.
    4. python3 tools/build_city.py export.geojson data/santiago/city.json

  Ways are returned whole (out geom), so streets, rivers and parks extend past the box;
  build_city.py clips everything to a 1500 m radius.
*/
[out:json][timeout:180];
(
  // buildings
  way["building"]({{bbox}});
  relation["building"]({{bbox}});

  // every road and path (cars, sidewalks, footways, bridges, tunnels are filtered later)
  way["highway"]({{bbox}});

  // parks, squares, grass, water and rivers
  way["leisure"]({{bbox}});
  relation["leisure"]({{bbox}});
  way["place"="square"]({{bbox}});
  way["landuse"="grass"]({{bbox}});
  way["natural"]({{bbox}});
  relation["natural"]({{bbox}});
  way["waterway"]({{bbox}});
  way["water"]({{bbox}});
  relation["water"]({{bbox}});

  // street furniture and trees
  node["natural"="tree"]({{bbox}});
  way["natural"="tree_row"]({{bbox}});
  node["highway"="street_lamp"]({{bbox}});
  node["highway"="traffic_signals"]({{bbox}});
  node["highway"="crossing"]({{bbox}});

  // shops and amenities (signs on facades)
  node["shop"]({{bbox}});
  node["amenity"]({{bbox}});

  // not used yet — uncomment for the next export (bus stops, Metro entrances, cable car)
  // node["highway"="bus_stop"]({{bbox}});
  // node["railway"="subway_entrance"]({{bbox}});
  // way["aerialway"]({{bbox}});
  // node["aerialway"="station"]({{bbox}});
);
out geom;
