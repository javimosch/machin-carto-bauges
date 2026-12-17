# farm_barn (farm): 24 x 12 m, 1 floor(s), gable roof at 55%
size 24 12
floors 1 4.6 ground=4.6
roof gable h=3.3 over=0.8
mat wall mat=materials/planks.mat size=2
mat roof mat=materials/slate_dark.mat size=2
mat core mat=materials/rubble.mat size=1
mat door color=#5a4030
mat trim color=#8a6a4c
mat metal color=#5a4332
module door door 1.1 2.2
module win window 1.0 1.4 sill=0.9 shutters
module bal window 1.0 1.9 sill=0.1 shutters balcony
module small window 0.6 0.8 sill=1.1
module big door 3.2 3.0
facade front 0 : . big . big .
facade back * : . . . . .
facade left * : small
