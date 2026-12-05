#!/bin/bash
set -euo pipefail

BASEMAP="https://build.protomaps.com/20260112.pmtiles"
MAP_BBOX="-96.604156,30.321781,-96.135035,30.868760"

# Higher zooms only cover a snapshot of the route bounds, padded by 4km, 2km, 1km and 500m.
# The map falls back to the closest lower zoom outside them.
TIERS=(
  "9 11 $MAP_BBOX"
  "12 12 -96.5159,30.5327,-96.2562,30.7109"
  "13 13 -96.4950,30.5507,-96.2771,30.6929"
  "14 14 -96.4846,30.5597,-96.2875,30.6839"
  "15 15 -96.4794,30.5642,-96.2928,30.6795"
)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUTPUT="$SCRIPT_DIR/../static/map/cstat.pmtiles"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

TIER_FILES=()
for tier in "${TIERS[@]}"; do
  read -r minzoom maxzoom bbox <<< "$tier"
  tier_file="$WORK_DIR/z$minzoom-$maxzoom.pmtiles"
  pmtiles extract \
    "$BASEMAP" \
    "$tier_file" \
    --bbox="$bbox" \
    --minzoom="$minzoom" \
    --maxzoom="$maxzoom"
  TIER_FILES+=("$tier_file")
done

mkdir -p "$(dirname "$OUTPUT")"
rm -f "$OUTPUT"
pmtiles merge "${TIER_FILES[@]}" "$OUTPUT"

ASSETS_BASE="https://protomaps.github.io/basemaps-assets"
MAP_DIR="$SCRIPT_DIR/../static/map"

SPRITE_THEMES=(light dark)
SPRITE_FILES=(".json" ".png" "@2x.json" "@2x.png")

for theme in "${SPRITE_THEMES[@]}"; do
  mkdir -p "$MAP_DIR/sprites"
  for file in "${SPRITE_FILES[@]}"; do
    curl -fsSL "$ASSETS_BASE/sprites/v4/$theme$file" -o "$MAP_DIR/sprites/$theme$file"
  done
done

FONTS=("Noto Sans Regular" "Noto Sans Medium" "Noto Sans Italic")
# Basic Latin, Latin-1, Latin Extended A/B, IPA, combining diacritics, general punctuation, currency/letterlike symbols
GLYPH_RANGES=(0-255 256-511 512-767 768-1023 8192-8447 8448-8703)

for font in "${FONTS[@]}"; do
  mkdir -p "$MAP_DIR/fonts/$font"
  for range in "${GLYPH_RANGES[@]}"; do
    curl -fsSL "$ASSETS_BASE/fonts/${font// /%20}/$range.pbf" -o "$MAP_DIR/fonts/$font/$range.pbf"
  done
done
