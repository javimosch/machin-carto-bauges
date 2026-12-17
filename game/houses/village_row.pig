# village_row (village): 16 x 9.5 m, 3 floor(s), gable roof at 65%
size 16 9.5
floors 3 2.7 ground=2.8
roof gable h=3.09 over=0.4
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
facade front 0 : win win door win win win
facade front 1-2 : win win win win win win
facade back * : small . small . small
facade left * : . small
facade right * : small
chimney 4.5 0
