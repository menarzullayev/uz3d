#!/bin/sh
# Puts the elevation model, the land cover and the building map on the terrain grid. Runs inside the map tools image.
# usage: terrain.sh <proj4> <xmin> <ymin> <xmax> <ymax> <step> <dem.tif> <cover.tif> <city.osm.pbf>
set -eu
P=$1
TE="$2 $3 $4 $5"
S=$6
# The word splitting of $TE is wanted: GDAL takes four arguments.
gdalwarp -q -overwrite -t_srs "$P" -te $TE -tr "$S" "$S" -r cubicspline -ot Float32 -of ENVI "/src/$7" /out/dsm.raw
gdalwarp -q -overwrite -t_srs "$P" -te $TE -tr "$S" "$S" -r mode -ot Byte -of ENVI "/src/$8" /out/cover.raw
ogr2ogr -q -f GPKG -t_srs "$P" /tmp/built.gpkg "/src/$9" -nln built -sql "select osm_id from multipolygons where building is not null"
gdal_rasterize -q -burn 100 -l built -te $TE -tr 4 4 -ot Byte -of GTiff -co COMPRESS=DEFLATE /tmp/built.gpkg /tmp/built.tif
# Percent of every grid cell that is under a roof.
gdalwarp -q -overwrite -te $TE -tr "$S" "$S" -r average -ot Byte -of ENVI /tmp/built.tif /out/built.raw
