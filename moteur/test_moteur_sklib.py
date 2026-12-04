from collections import defaultdict
from skidl import Pin, Part, Alias, SchLib, SKIDL, TEMPLATE

from skidl.pin import pin_types

SKIDL_lib_version = '0.0.1'

test_moteur = SchLib(tool=SKIDL).add_parts(*[
        Part(**{ 'name':'Bornier 2 points pas 5,08 mm', 'dest':TEMPLATE, 'tool':SKIDL, 'aliases':Alias({'Bornier 2 points pas 5,08 mm'}), 'ref_prefix':'J', 'fplist':None, 'footprint':None, 'keywords':None, 'description':'', 'datasheet':None, 'pins':[
            Pin(num='1',name='+9V',func=pin_types.UNSPEC),
            Pin(num='2',name='GND',func=pin_types.UNSPEC)] }),
        Part(**{ 'name':'680 Ω', 'dest':TEMPLATE, 'tool':SKIDL, 'aliases':Alias({'680 Ω'}), 'ref_prefix':'R', 'fplist':None, 'footprint':'Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal', 'keywords':None, 'description':'', 'datasheet':None, 'pins':[
            Pin(num='1',name='1',func=pin_types.UNSPEC),
            Pin(num='2',name='2',func=pin_types.UNSPEC)] }),
        Part(**{ 'name':'LED rouge 5 mm', 'dest':TEMPLATE, 'tool':SKIDL, 'aliases':Alias({'LED rouge 5 mm'}), 'ref_prefix':'D', 'fplist':None, 'footprint':'Diode_THT:D_DO-41_SOD81_P10.16mm_Horizontal', 'keywords':None, 'description':'', 'datasheet':None, 'pins':[
            Pin(num='A',name='Anode',func=pin_types.UNSPEC),
            Pin(num='K',name='Cathode',func=pin_types.UNSPEC)] })])