# village_small (village): 8.5 x 7.5 m, 2 floor(s), gable roof at 70%
size 8.5 7.5
floors 2 2.7 ground=2.8
roof gable h=2.62 over=0.4
mat wall mat=materials/plaster_ochre.mat size=3
mat roof mat=materials/slate_dark.mat size=2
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
chimney 2.4 0
