# farm_a (farm): 17 x 10 m, 2 floor(s), gable roof at 72%
size 17 10
floors 2 2.9 ground=3.1
roof gable h=3.6 over=0.6
mat wall mat=materials/rubble.mat size=2
mat roof mat=materials/slate_pale.mat size=2
mat core mat=materials/rubble.mat size=1
mat door color=#5a4030
mat trim color=#8a6a4c
mat metal color=#5a4332
module door door 1.1 2.2
module win window 1.0 1.4 sill=0.9 shutters
module bal window 1.0 1.9 sill=0.1 shutters balcony
module small window 0.6 0.8 sill=1.1
module big door 2.2 2.3
facade front 0 : small door small . small door small
facade front 1 : . small . . small . .
facade back * : small . . small . . small
facade left * : small
facade right * : small
chimney 4.8 0
