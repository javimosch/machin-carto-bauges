# farm_hip (farm): 14 x 11 m, 2 floor(s), hip roof at 60%
size 14 11
floors 2 2.9 ground=3.1
roof hip h=3.3 over=0.6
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
facade front 0 : small door small door small
facade front 1 : . small . . small
facade back * : small . . small .
facade left * : small
facade right * : small
chimney 3.9 0
