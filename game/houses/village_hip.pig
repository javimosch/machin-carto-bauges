# village_hip (village): 9.5 x 9.5 m, 2 floor(s), hip roof at 60%
size 9.5 9.5
floors 2 2.8 ground=2.9
roof hip h=2.85 over=0.45
mat wall mat=materials/plaster_cream.mat size=3
mat roof mat=materials/tile_brown.mat size=2
mat core mat=materials/rubble.mat size=1
mat door color=#7a3b2e
mat trim color=#c8bfa6
mat metal color=#5a4332
module door door 1.1 2.2
module win window 1.0 1.4 sill=0.9 shutters
module bal window 1.0 1.9 sill=0.1 shutters balcony
module small window 0.6 0.8 sill=1.1
module big door 2.2 2.3
facade front 0 : win door win
facade front 1-1 : win bal win
facade back * : small .
facade left * : . small
facade right * : small
chimney 2.7 0
