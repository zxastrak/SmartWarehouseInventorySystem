import 'package:flutter/material.dart';
import '../models/models.dart';
import 'inbound_work_screen.dart';

class PutawayWorkScreen extends StatelessWidget {
  final InboundShipmentModel shipment;
  final InboundShipmentItemModel? focusedItem;
  final String? subCode;

  const PutawayWorkScreen({
    super.key,
    required this.shipment,
    this.focusedItem,
    this.subCode,
  });

  @override
  Widget build(BuildContext context) {
    return InboundWorkScreen(
      shipment: shipment,
      focusedItem: focusedItem,
      subCode: subCode,
    );
  }
}
