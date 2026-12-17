# village_a (village): 11 x 8.5 m, 2 floor(s), gable roof at 75%
size 11 8.5
floors 2 2.8 ground=2.9
roof gable h=3.19 over=0.45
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
facade front 0 : win door win win
facade front 1-1 : win bal win win
facade back * : small . small
facade left * : . small
facade right * : small
chimney 3.1 0
